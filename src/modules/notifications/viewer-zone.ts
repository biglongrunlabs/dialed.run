/**
 * The zone a signed-in runner's own times read in (R-96 (3)): the home
 * place's (`user_profiles.time_zone`), else the zone of the device the
 * request came from (`./device-zone`), else none, which the formatters mark
 * as UTC. Never a run's zone, which is onboarding's `runnerTimeZone`
 * fallback: right for a day boundary, wrong for "what time is it where you
 * live".
 *
 * Here rather than in onboarding, which owns the column's writers: account
 * needs this read, and account → onboarding → closet → account is a cycle.
 */
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../db/schema-core";
import { homeZoneOf } from "../../lib/dates";
import type { ViewerZone } from "../../lib/dates";
import { firstColumnWhere } from "../../lib/sql/keyed-read";
import { requestDeviceZone } from "./device-zone";

type Db = DrizzleD1Database<Record<string, unknown>>;

/**
 * The runner's own clock: their place's zone, else their device's.
 */
export async function viewerZone(db: Db, userId: string): Promise<ViewerZone> {
  const home = await homeZoneOnly(db, userId);
  return home.homeZone === undefined ? homeZoneOf(requestDeviceZone()) : home;
}

/**
 * The runner's place's zone and nothing else, for a time the runner's own
 * device is not behind: one the Desk writes into an email about them.
 */
export async function homeZoneOnly(
  db: Db,
  userId: string,
): Promise<ViewerZone> {
  return homeZoneOf(
    await firstColumnWhere(
      db,
      userProfiles,
      userProfiles.timeZone,
      eq(userProfiles.userId, userId),
    ),
  );
}
