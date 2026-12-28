import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../../db/schema-core";
import { SHARED_AUDIENCE, writableAudienceOf } from "../../../lib/contracts";
import type { WritableAudience } from "../../../lib/contracts";
import { isUnconfirmed } from "../../account/verification";

/**
 * The audience a new entry starts with (D-109): the runner's own default,
 * or `runners` with no profile row yet. A stored `groups` default starts it
 * `private` (`writableAudienceOf`).
 *
 * This is the seed, not the state: a later change of the default never
 * republishes an entry, and one made private stays private.
 *
 * An unconfirmed runner's entries start private (D-50). The stored default is
 * left alone, so confirming brings it back.
 */
// fallow-ignore-next-line code-duplication -- rhymes with onboarding/profile.ts's hasOnboarded: same select-by-userId-with-limit-1-then-??-default shape, but a different column with a different default (public-by-default vs not-yet-onboarded) that will evolve on its own product timeline
export async function defaultAudienceFor(
  database: DrizzleD1Database,
  userId: string,
): Promise<WritableAudience> {
  const [profile] = await database
    .select({ defaultAudience: userProfiles.defaultAudience })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  // No profile row yet: `test/feed/share-default.test.ts` covers the fallback.
  return (await isUnconfirmed(database, userId))
    ? "private"
    : writableAudienceOf(profile?.defaultAudience ?? SHARED_AUDIENCE);
}

/**
 * The runner's chosen audience for one entry, as it may be stored: an
 * unconfirmed runner's entry stays private whatever the toggle said
 * (decision D-50), so a verdict saved before confirming cannot share it.
 */
export async function audienceAsChosen(
  database: DrizzleD1Database,
  userId: string,
  audience: WritableAudience,
): Promise<WritableAudience> {
  return (await isUnconfirmed(database, userId)) ? "private" : audience;
}
