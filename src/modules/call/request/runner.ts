/**
 * What the Call reads of the runner's `user_profiles` row: their thermal level,
 * their home place for a forecast, and the units and clock the Call tab draws
 * in.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";

import { userProfiles } from "../../../db/schema-core";
import type { coreDb } from "../../../env";
import { latitudeSchema, longitudeSchema } from "../../../lib/contracts";
import type { CallRequest } from "../contract";

type CoreDb = ReturnType<typeof coreDb>;

export function runnerRowOf(db: CoreDb, runnerId: string) {
  return db
    .select({
      thermalLevel: userProfiles.thermalLevel,
      lat: userProfiles.lat,
      lng: userProfiles.lng,
      // The Call tab's units and clock, read with the rest of the row. The
      // tab reads the profile again only when this row has no zone.
      temp: userProfiles.tempUnit,
      distance: userProfiles.distanceUnit,
      timeZone: userProfiles.timeZone,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, runnerId));
}

export type RunnerRow = Awaited<ReturnType<typeof runnerRowOf>>[number];

/**
 * `climateZone` is never set: nothing assigns a runner a zone yet, so the
 * scorer backs off to the rung that needs none.
 */
export function runnerFrom(rows: readonly RunnerRow[]): CallRequest["runner"] {
  return { thermalLevel: rows[0]?.thermalLevel ?? undefined };
}

export interface Place {
  lat: number;
  lng: number;
}

/**
The runner's home place, or none: no profile row, or a place not set whole.
Its schema is built on call, so the coordinate bounds are not static
mutants of `lib/contracts/garments` (design 283).
*/
export function placeFrom(row: RunnerRow | undefined): Place | undefined {
  return z
    .object({ lat: latitudeSchema(), lng: longitudeSchema() })
    .safeParse(row).data;
}
