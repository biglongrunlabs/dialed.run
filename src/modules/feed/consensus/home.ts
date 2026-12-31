/**
 * Where "Your conditions" looks without asking for the location. This only
 * reads `user_profiles`; onboarding is the one writer of its place
 * (`placeWrite` in `onboarding/profile.ts`, FEED-5).
 */
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../../db/schema-core";
import { coreDb } from "../../../env";

export interface ConditionsHome {
  /**
  Saved coordinates, from the browser's location or a found city.
  */
  coords: { lat: number; lng: number } | undefined;
  /**
  The profile's city label, if there is one: the provider's name for a
  city the runner found. Never parsed into coordinates.
  */
  cityLabel: string | undefined;
}

/**
 * The read, by the profile's primary key, apart so a test can read its
 * plan.
 */
// fallow-ignore-next-line code-duplication -- a read of the profile row by its key; the call's runnerRowOf reads other columns of it for another screen
export function conditionsHomeStatement(db: DrizzleD1Database, userId: string) {
  return db
    .select({
      lat: userProfiles.lat,
      lng: userProfiles.lng,
      cityLabel: userProfiles.cityLabel,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
}

export async function conditionsHome(userId: string): Promise<ConditionsHome> {
  const [row] = await conditionsHomeStatement(coreDb(), userId);
  const lat = row?.lat ?? undefined;
  const lng = row?.lng ?? undefined;
  return {
    coords: lat === undefined || lng === undefined ? undefined : { lat, lng },
    cityLabel: row?.cityLabel ?? undefined,
  };
}
