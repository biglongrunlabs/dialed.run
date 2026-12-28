import type { DrizzleD1Database } from "drizzle-orm/d1";

import { weatherObservations } from "../src/db/schema-weather";
import { newUlid } from "../src/lib/ids";
import { nowSeconds } from "../src/lib/now";
import { settlesAt } from "../src/modules/weather/settles";

/**
 * One hour's reading for the shared weather cache. No `source` and no
 * `fetchedAt`: the one writer stores only the provider's readings, at the
 * moment it fetched them.
 */
export type SeededObservation = Omit<
  typeof weatherObservations.$inferInsert,
  "id" | "source" | "fetchedAt"
> & { id?: string };

/**
 * **The one way a test puts a reading in `weather_observations`** (#1363),
 * for the worker tests and the e2e specs alike; a scan holds every other
 * insert out (`test/architecture/weather-rows.test.ts`).
 *
 * It keeps the writer's own rule (`settlesAt`, D-156): an hour enters the
 * cache only once it has settled, so one that has not at the test's clock
 * throws. A reader tested against a row production can never hold passes
 * here and finds nothing there (#1354).
 *
 * `now` is the clock the test reads the row at: the real one, or a faked
 * one, unless the test hands its reader a moment of its own.
 *
 * Built, not run: await it, or chain what a cell already there should do.
 */
export function insertObservation<TSchema extends Record<string, unknown>>(
  weather: DrizzleD1Database<TSchema>,
  { id = newUlid(), ...reading }: SeededObservation,
  now: number = nowSeconds(),
) {
  const settled = settlesAt(reading.hourBucket);
  if (settled > now) {
    throw new Error(
      `No production writer can have cached hour ${String(reading.hourBucket)} at ${String(now)}: it settles at ${String(settled)} (src/modules/weather/settles.ts). Seed an earlier hour.`,
    );
  }
  return weather
    .insert(weatherObservations)
    .values({ ...reading, id, source: "visualcrossing", fetchedAt: now });
}
