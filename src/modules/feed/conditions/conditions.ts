/**
 * Conditions for the feed, over the weather module's reads. Only
 * `modules/weather` touches `dialed-weather` (docs/architecture.md), and it
 * derives a run's conditions too (`weather/run-conditions.ts`).
 *
 * This file reaches `env` through the weather barrel, so a component may not
 * import a value from it: the client build would have to resolve
 * `cloudflare:workers`. Pure helpers live in lib/contracts/temperature.ts.
 */
import { inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { runs } from "../../../db/schema-core";
import { readInChunks } from "../../../lib/chunked";
import { pointSpan } from "../../../lib/contracts";
import type { Conditions, WeatherObservation } from "../../../lib/contracts";
import { captureException } from "../../ops/sentry";
import {
  conditionsForRuns,
  forecastFor,
  isWeatherBudgetSpent,
} from "../../weather";
import type { ForecastFetch } from "../../weather";

type CoreDb = DrizzleD1Database;

export { pointSpan } from "../../../lib/contracts";
export type { Conditions, ConditionsSpan } from "../../../lib/contracts";

/**
 * A batch of runs' conditions, by run id: the weather module's derivation
 * (`weather/run-conditions.ts`), under the feed's name for it.
 */
export const observationsForRuns = conditionsForRuns;

/**
 * Observations for a set of entries, by way of their runs. Assembled in code
 * because `DIALED_CORE` and `DIALED_WEATHER` are separate databases and D1
 * cannot join across them (law 8c).
 */
export async function observationsForEntries(
  database: CoreDb,
  entries: readonly { runId: string }[],
): Promise<Map<string, Conditions>> {
  // In chunks: the list can be a runner's last 200 entries, and D1 refuses
  // more than 100 bound parameters in one statement.
  const rows = await readInChunks(
    entries.map((entry) => entry.runId),
    (runIds) =>
      database
        .select({
          id: runs.id,
          lat: runs.lat,
          lng: runs.lng,
          startedAt: runs.startedAt,
          durationS: runs.durationS,
        })
        .from(runs)
        .where(inArray(runs.id, runIds)),
  );
  return conditionsForRuns(rows);
}

/**
 * Where the viewer's reading for now comes from: `weather`'s forecast path
 * under their own budget (design 306), and where a failure is told. A
 * parameter rather than an import, so a test can hand in a fetch that
 * fails and see what is reported.
 */
export interface NowReading {
  fetch: ForecastFetch;
  report: (error: unknown) => void;
}

/**
 * The viewer's reading, each provider call counted against their budget,
 * and a provider that fails reported with who was looking (law 7).
 * `report` is a parameter so a test can see what is told.
 */
export function nowReadingFor(
  viewerId: string,
  report: typeof captureException = captureException,
): NowReading {
  return {
    fetch: forecastFor(viewerId),
    report: (error) => {
      report(error, { userId: viewerId, surface: "conditions-now" });
    },
  };
}

/**
 * The viewer's conditions now at their place: the reading for this hour
 * from `weather`'s forecast cache, or one provider call when it has none
 * under an hour old (design 306). Never the observation cache, which only
 * holds an hour two hours after it ends (D-156).
 *
 * **Degrade, don't fail** (law 5). A spent budget or a provider that fails
 * answers undefined, which the screen already says as "No weather yet":
 * not knowing the weather is a different statement from nobody running in
 * it. Only the provider's failure is reported; a spent budget is the
 * budget working.
 */
export async function currentConditions(
  lat: number,
  lng: number,
  nowEpochSeconds: number,
  now: NowReading,
): Promise<Conditions | undefined> {
  let reading: WeatherObservation;
  try {
    reading = await now.fetch(lat, lng, new Date(nowEpochSeconds * 1000));
  } catch (error) {
    if (!isWeatherBudgetSpent(error)) now.report(error);
    return undefined;
  }
  return {
    tempC: reading.tempC,
    feelsLikeC: reading.feelsLikeC,
    precipMm: reading.precipMm,
    condition: reading.condition,
    windKph: reading.windKph,
    source: "visualcrossing",
    ...(reading.timeZone !== undefined && { timeZone: reading.timeZone }),
    // A live reading is one hour, so its span is that hour: a viewer's
    // conditions then compare with a run's.
    span: pointSpan(reading.tempC, reading.feelsLikeC),
  };
}

/**
 * The viewer's conditions now when both coordinates are known, and nothing
 * when either is not.
 */
export async function conditionsAt(
  lat: number | undefined,
  lng: number | undefined,
  nowEpochSeconds: number,
  now: NowReading,
): Promise<Conditions | undefined> {
  return lat === undefined || lng === undefined
    ? undefined
    : currentConditions(lat, lng, nowEpochSeconds, now);
}
