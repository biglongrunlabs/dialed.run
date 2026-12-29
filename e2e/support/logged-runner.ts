import type { Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import {
  outfitEntries,
  outfitEntryItems,
  runs,
  userProfiles,
  wardrobeItems,
} from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import type { Afterwards } from "./a11y";
import { signInAsKnownUser } from "./known-user";
import { withLocalDb, type LocalDatabases } from "./local-db";
import { deleteOwnRows } from "./own-rows";

/**
 * A runner of a spec's own, for a state that depends on everything the
 * account holds (#2442): "All logged" needs a queue nobody else added to.
 * Seeded rather than typed in, so a state that takes six runs takes one
 * write.
 */
export interface LoggedRunner {
  readonly id: string;
  readonly handle: string;
  readonly profile?: Partial<typeof userProfiles.$inferInsert>;
}

async function forgetLogged(userId: string): Promise<void> {
  await withLocalDb(async ({ core }) => {
    const mine = core
      .select({ id: outfitEntries.id })
      .from(outfitEntries)
      .where(eq(outfitEntries.userId, userId));
    await core
      .delete(outfitEntryItems)
      .where(inArray(outfitEntryItems.entryId, mine));
    await deleteOwnRows(core, userId, [outfitEntries, runs, wardrobeItems]);
  });
}

/**
 * Signs the page in as `runner`, past onboarding, with what `seed` logs
 * for them. What an interrupted run left is cleared first, and what this
 * one leaves is cleared after.
 */
export async function signInAsLoggedRunner(
  page: Page,
  afterwards: Afterwards,
  { id, handle, profile }: LoggedRunner,
  seed?: (db: LocalDatabases) => Promise<void>,
): Promise<void> {
  afterwards(() => forgetLogged(id));
  await forgetLogged(id);
  await signInAsKnownUser(page, id, handle);
  await withLocalDb(async (db) => {
    await db.core
      .update(userProfiles)
      .set({
        onboardingComplete: true,
        tempUnit: "f",
        distanceUnit: "mi",
        timeZone: "America/Chicago",
        ...profile,
      })
      .where(eq(userProfiles.userId, id));
    await seed?.(db);
  });
}

/**
 * One run of theirs, `daysAgo` at the same hour, and its kit when `kit` is
 * given: its pieces' ids, which may be none. Answers with both ids.
 */
export async function logRun(
  core: DrizzleD1Database,
  userId: string,
  {
    daysAgo,
    kit,
    entry,
    ...run
  }: Partial<typeof runs.$inferInsert> & {
    daysAgo: number;
    kit?: readonly string[];
    entry?: Partial<typeof outfitEntries.$inferInsert>;
  },
): Promise<{ runId: string; entryId: string }> {
  const ids = { runId: newUlid(), entryId: newUlid() };
  const startedAt = nowSeconds() - daysAgo * 86_400;
  await core.insert(runs).values({
    id: ids.runId,
    userId,
    title: "Lakewalk loop",
    startedAt,
    durationS: 2700,
    distanceM: 8047,
    source: "manual",
    weatherStatus: "none",
    ...run,
  });
  if (kit !== undefined) await logKit(core, userId, ids, kit, entry);
  return ids;
}

/**
The entry on a seeded run, and its pieces.
*/
async function logKit(
  core: DrizzleD1Database,
  userId: string,
  { runId, entryId }: { runId: string; entryId: string },
  kit: readonly string[],
  entry: Partial<typeof outfitEntries.$inferInsert> = {},
): Promise<void> {
  await core.insert(outfitEntries).values({
    id: entryId,
    userId,
    runId,
    createdAt: nowSeconds(),
    ...entry,
  });
  if (kit.length > 0) {
    await core
      .insert(outfitEntryItems)
      .values(kit.map((itemId) => ({ entryId, itemId })));
  }
}

/**
 * One piece in their closet, a top unless `piece` says otherwise. Answers
 * with its id.
 */
export async function addPiece(
  core: DrizzleD1Database,
  userId: string,
  piece: Partial<typeof wardrobeItems.$inferInsert> & { name: string },
): Promise<string> {
  const id = newUlid();
  await core.insert(wardrobeItems).values({
    id,
    userId,
    category: "top",
    createdAt: nowSeconds(),
    ...piece,
  });
  return id;
}
