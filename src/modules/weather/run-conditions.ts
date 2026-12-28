/**
 * A run's conditions, derived from the weather cache and the runner's own
 * band: the starting hour's reading and the span over every hour it
 * touched. The feed and the copy written to core (`run_conditions`, D-175)
 * share it. It lives here because `feed` imports `weather`, never the
 * reverse.
 */
import { isTimeZone } from "../../lib/dates";
import { pointSpan } from "../../lib/contracts";
import type { Conditions } from "../../lib/contracts";
import { manualReadingsForRuns, observationsAtCells } from "./read";
import { runHourKeys } from "./store";
import type { ObservationRow } from "./store";

/**
One observation cache cell, as a Map key.
*/
function cellKey(latR: number, lngR: number, hourBucket: number): string {
  return `${String(latR)}|${String(lngR)}|${String(hourBucket)}`;
}

export interface Locatable {
  id: string;
  lat: number | null;
  lng: number | null;
  startedAt: number;
  /** How far past `startedAt` to read. Without it a 2-hour run reads as
   *  the hour it began in, which is R-5. */
  durationS: number;
}

/**
 * A stored zone as a field to spread, present only if this runtime's `Intl`
 * accepts it (R-96): the text came from a third party, and an unusable one
 * would throw at render time. Absent rather than `undefined`, which
 * `toStrictEqual` and serialisers can tell apart.
 */
export function zoneField(stored: string | null): { timeZone?: string } {
  return isTimeZone(stored) ? { timeZone: stored } : {};
}

/**
 * Resolve observations for a batch of runs via cache-key index seeks, plus
 * each run's own band.
 *
 * **A band belongs to its run only** (B1). It is read by run id, never by
 * cell, and it wins over the cell for that run: it is what the runner chose
 * for it. Bands come back tagged `manual`; callers that aggregate must
 * exclude them, and per-run display may show them.
 */
export async function conditionsForRuns(
  batch: readonly Locatable[],
): Promise<Map<string, Conditions>> {
  // Every hour the run touched, by the walk `attach.ts` resolves hours with:
  // a second copy could look for an hour the writer never fetched.
  const spans = batch.flatMap((run) =>
    run.lat === null || run.lng === null
      ? []
      : {
          runId: run.id,
          keys: runHourKeys(run.lat, run.lng, run.startedAt, run.durationS),
        },
  );
  // Keyed by cache cell, since a page of runs asks for hundreds of cells.
  const byCell = new Map<string, ObservationRow>();
  const cells = await observationsAtCells(spans.flatMap(({ keys }) => keys));
  for (const row of cells) {
    byCell.set(cellKey(row.latR, row.lngR, row.hourBucket), row);
  }

  const result = new Map<string, Conditions>();
  // Every run's band, a run with no place included (#1813): a band is keyed
  // by its run, and for a run with no cache cell it is the only answer.
  const bands = await manualReadingsForRuns(batch.map((run) => run.id));
  for (const [runId, band] of bands) {
    // A band is one pick for the whole run: its span is that one point.
    result.set(runId, {
      tempC: band.tempC,
      feelsLikeC: band.feelsLikeC,
      precipMm: band.precipMm,
      condition: band.condition,
      windKph: band.windKph,
      source: band.source,
      span: pointSpan(band.tempC, band.feelsLikeC),
      // The picked sky, so a band reads back whole wherever it is
      // drawn (R2-RUNS-04). Absent rather than undefined on a band set
      // before the sheet asked.
      ...(band.sky !== undefined && { sky: band.sky }),
    });
  }
  for (const { runId, keys } of spans) {
    // The runner's band wins over the cell.
    if (bands.has(runId)) continue;
    // Aligned with `keys`, so index 0 is the *starting* hour whether or
    // not it resolved. Taking "the first row found" instead would let a
    // run whose start never resolved answer with its second hour, under a
    // field that means "what they set out in".
    const hourRows = keys.map((key) =>
      byCell.get(cellKey(key.latR, key.lngR, key.hourBucket)),
    );
    const [start] = hourRows;
    // `tempC`/`feelsLikeC` mean the starting hour, so a run missing it has no
    // conditions. One missing only *later* hours still answers.
    if (start === undefined) continue;
    const hours = hourRows.flatMap((row) => (row === undefined ? [] : [row]));
    result.set(runId, {
      tempC: start.tempC,
      feelsLikeC: start.feelsLikeC,
      precipMm: start.precipMm,
      condition: start.condition,
      windKph: start.windKph,
      source: start.source,
      // The starting hour's zone — a run does not change zone mid-run in
      // any way the date on its card cares about.
      ...zoneField(start.timeZone),
      span: {
        minTempC: Math.min(...hours.map((h) => h.tempC)),
        maxTempC: Math.max(...hours.map((h) => h.tempC)),
        minFeelsLikeC: Math.min(...hours.map((h) => h.feelsLikeC)),
        maxFeelsLikeC: Math.max(...hours.map((h) => h.feelsLikeC)),
      },
    });
  }
  return result;
}
