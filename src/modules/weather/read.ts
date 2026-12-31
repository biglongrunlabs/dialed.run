/**
 * Conditions reads for other modules: only `modules/weather` may touch
 * `dialed-weather` (docs/architecture.md).
 */
import { and, eq, inArray, or } from "drizzle-orm";

import { runs } from "../../db/schema-core";
import { weatherObservations } from "../../db/schema-weather";
import { coreDb, weatherDb } from "../../env";
import { chunked, readInChunks } from "../../lib/chunked";
import type { ManualSky, WeatherObservation } from "../../lib/contracts";
import { ulidSchema, type Ulid } from "../../lib/ids";
import {
  bandObservation,
  cacheKeyFor,
  manualBandsFor,
  matchesKey,
  toWeatherObservation,
} from "./store";
import type { CacheKey, ObservationRow } from "./store";

/**
An observation plus whether it was fetched or is a runner's own band.
*/
export type WeatherReading = WeatherObservation & {
  source: "visualcrossing" | "manual";
  /**
   * The sky a runner picked in R2b (task 127, STR-12) — only ever on a
   * `manual` reading, and absent on a band set before the sheet asked.
   */
  sky?: ManualSky;
};

function keyString(latR: number, lngR: number, hourBucket: number): string {
  return `${String(latR)}|${String(lngR)}|${String(hourBucket)}`;
}

/**
 * The bands runners set for these runs (R2b), as readings, by run id.
 *
 * A band is its run's conditions and nobody else's (B1): it is read by run
 * id, never by cache cell, so another runner at the same place and hour
 * never sees it. Tagged `manual`, which is what every aggregate excludes.
 * A run with no band is simply absent — its conditions, if any, are the
 * real observation at its cell.
 */
export async function manualReadingsForRuns(
  runIds: readonly string[],
): Promise<Map<string, WeatherReading>> {
  const bands = await manualBandsFor(runIds);
  return new Map(
    bands.map((band) => [
      band.runId,
      {
        ...bandObservation(band),
        source: "manual" as const,
        ...(band.sky !== null && { sky: band.sky }),
      },
    ]),
  );
}

/**
 * Runs per read of the weather cache. Each is three bound parameters — a
 * latitude, a longitude and an hour — and D1 refuses a statement with
 * more than a hundred, so 33 is the ceiling; 30 leaves a margin.
 */
export const CELLS_PER_READ = 30;

/**
 * Each run's starting-hour observation, by run id. Real observations only: a
 * band is never in the cache (contracts.md). A run with no location, or
 * whose hour was never fetched, is absent.
 *
 * **Any number of runs**: both reads are chunked under D1's
 * hundred-parameter cap here.
 */
export async function observationsForRuns(
  runIds: readonly Ulid[],
): Promise<Map<Ulid, WeatherObservation>> {
  const result = new Map<Ulid, WeatherObservation>();
  const core = coreDb();
  const runRows = await readInChunks(runIds, (chunk) =>
    // fallow-ignore-next-line code-duplication -- a chunked read of runs by id; it rhymes with products' chunked read in query shape, over another table
    core
      .select({
        id: runs.id,
        lat: runs.lat,
        lng: runs.lng,
        startedAt: runs.startedAt,
      })
      .from(runs)
      .where(inArray(runs.id, chunk)),
  );

  // Dropped rather than keyed, and the distinction matters: `cacheKeyFor`
  // rounds, so a null coordinate keys to 0 — a run with no location would
  // be handed the weather at Null Island, which is a real place in the
  // cache the moment anyone runs near the Gulf of Guinea.
  const keyed = runRows.flatMap((r) =>
    r.lat === null || r.lng === null
      ? []
      : {
          runId: ulidSchema.parse(r.id),
          key: cacheKeyFor(r.lat, r.lng, new Date(r.startedAt * 1000)),
        },
  );

  const weather = weatherDb();
  const rows = await readInChunks(
    keyed,
    (chunk) =>
      weather
        .select()
        .from(weatherObservations)
        .where(
          or(
            // Equivalent mutant: emptying this callback widens the scan to
            // every row and cannot change the result, which is looked up
            // by cell key afterwards. It is a query-cost guard, and cost
            // is the one thing no assertion here can see.
            // Stryker disable next-line ArrowFunction
            ...chunk.map(({ key }) =>
              and(
                eq(weatherObservations.latR, key.latR),
                eq(weatherObservations.lngR, key.lngR),
                eq(weatherObservations.hourBucket, key.hourBucket),
              ),
            ),
          ),
        ),
    CELLS_PER_READ,
  );

  const bySourceKey = new Map(
    rows.map((row) => [keyString(row.latR, row.lngR, row.hourBucket), row]),
  );

  for (const { runId, key } of keyed) {
    const row = bySourceKey.get(keyString(key.latR, key.lngR, key.hourBucket));
    if (row) {
      result.set(runId, toWeatherObservation(row));
    }
  }
  return result;
}

/**
 * Cells per read in `observationsAtCells`: three bound parameters each,
 * under D1's hundred, with room to spare.
 */
const CELLS_PER_ROW_READ = 20;

/**
 * The cached real observations at exactly these cells, as stored rows, for
 * `conditionsForRuns`, which needs each row's own key and zone. In no
 * particular order, and a cell nothing was fetched for is absent: the caller
 * matches by key. Runs that share a cell and hour ask for it once.
 */
export async function observationsAtCells(
  keys: readonly CacheKey[],
): Promise<ObservationRow[]> {
  const db = weatherDb();
  const found: ObservationRow[] = [];
  const byCell = new Map(
    keys.map((key) => [keyString(key.latR, key.lngR, key.hourBucket), key]),
  );
  const cells = Array.from(byCell.values(), (key) => matchesKey(key));
  for (const chunk of chunked(cells, CELLS_PER_ROW_READ)) {
    found.push(
      ...(await db
        .select()
        .from(weatherObservations)
        .where(or(...chunk))),
    );
  }
  return found;
}
