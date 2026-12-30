import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../../db/schema-core";
import {
  defaultUnits,
  distanceUnitSchema,
  tempUnitSchema,
} from "../../../lib/contracts";
import type { Units } from "../../../lib/contracts";

/**
 * The units this person reads their own data in, or the defaults for a
 * signed-out viewer or one with no profile row.
 *
 * Parsed, not cast: a stored value can predate a change of vocabulary. One
 * that fails to parse falls back rather than throwing, since a stale unit
 * must not stop the feed rendering (law 5).
 */
export async function unitsFor(
  database: DrizzleD1Database,
  userId: string | undefined,
): Promise<Units> {
  if (userId === undefined) return defaultUnits();

  // By the profile's key: one row or none.
  const rows = await database
    .select({
      temp: userProfiles.tempUnit,
      distance: userProfiles.distanceUnit,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  return unitsOf(rows[0]);
}

/**
 * The units a profile row holds, each defaulted when unset or unknown:
 * for a caller that read the row with other columns, in one statement.
 */
export function unitsOf(
  row: { temp: unknown; distance: unknown } | undefined,
): Units {
  if (row === undefined) return defaultUnits();
  const temp = tempUnitSchema().safeParse(row.temp);
  const distance = distanceUnitSchema().safeParse(row.distance);
  return {
    temp: temp.success ? temp.data : defaultUnits().temp,
    distance: distance.success ? distance.data : defaultUnits().distance,
  };
}
