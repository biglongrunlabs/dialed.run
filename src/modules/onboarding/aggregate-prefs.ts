import { eq, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import type { PrimaryCoreDb } from "../../env";
import { userProfiles } from "../../db/schema-core";
import { changedSinceLoaded } from "../../lib/seen-revision";
import { heldProfileWrite } from "./held-write";
import type { CountInTotalsPress, CountInTotalsState } from "./inputs";

/**
 * Whether a runner's runs count in published anonymous totals (D-108 D)
 * and in the in-app Same conditions block, which reads the column itself
 * (`feed/consensus/consensus.ts`). The writer behind Settings › Privacy's
 * switch is reached through `requireUserId()`, not the confirmed gate:
 * turning totals off must never wait on a confirm.
 */

/**
 * The switch as stored. A runner with no profile row is counted, at
 * revision 0, as the columns' defaults say: nothing creates the row at
 * signup.
 */
export async function countsInTotals(
  db: DrizzleD1Database,
  userId: string,
): Promise<CountInTotalsState> {
  const [row] = await db
    .select({
      countInTotals: userProfiles.countInTotals,
      revision: userProfiles.countInTotalsRevision,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  return row ?? { countInTotals: true, revision: 0 };
}

/**
 * Settings › Privacy's switch (D-108 D). Off takes effect at the next
 * guide rebuild, within a month (D-133), which is the guide job's to
 * honour, not this writer's.
 *
 * **Held to the revision the page saw**: the update lands only `WHERE
 * count_in_totals_revision = <seen>` and bumps it, so a late duplicate of
 * an older press cannot put a runner's runs back in the totals after they
 * turned them off (`heldProfileWrite`, which also makes the row a first
 * press needs).
 *
 * A press that wrote nothing is refused, unless the switch already says
 * what it asked: a retry of a press that landed has changed nothing.
 */
export async function setCountInTotals(
  db: PrimaryCoreDb,
  userId: string,
  { countInTotals, seenRevision }: CountInTotalsPress,
): Promise<CountInTotalsState> {
  const revision = userProfiles.countInTotalsRevision;
  const [written] = await heldProfileWrite(
    db,
    {
      userId,
      seen: seenRevision,
      revision,
      fresh: { countInTotals, countInTotalsRevision: 1 },
      set: { countInTotals, countInTotalsRevision: sql`${revision} + 1` },
    },
    { countInTotals: userProfiles.countInTotals, revision },
  );
  if (written !== undefined) return written;
  const stored = await countsInTotals(db, userId);
  if (stored.countInTotals === countInTotals) return stored;
  throw changedSinceLoaded();
}
