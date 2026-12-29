/**
 * Everything a runner did in a test, gone, with the account kept.
 *
 * Each server's accounts and Desk are shared by every spec that server
 * gets, and which specs those are, and in what order, is the scheduler's
 * choice (design 516). So a walk that adds rows through the screens, where
 * no fixture knows their ids, clears them when it is over: register it
 * with `afterwards(…)`, which runs after a timeout too.
 *
 * Not the profile or the sign-in: the account is the next spec's. A walk
 * that changes one of those puts it back itself.
 */
import { eq, inArray } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import {
  accountDeletions,
  entryPhotos,
  entryTags,
  followNotices,
  follows,
  imports,
  moderationActions,
  notifications,
  outfitEntries,
  outfitEntryItems,
  reactions,
  reports,
  reviewQueue,
  runConditions,
  runs,
  wardrobeItems,
} from "../../src/db/schema-core";
import { withLocalDb } from "./local-db";

/**
 * Tables and the column that finds the rows to delete.
 */
type Rows = readonly (readonly [SQLiteTable, SQLiteColumn])[];

/**
 * What hangs off an entry, or waits on Review for it.
 */
const byEntry = (): Rows => [
  [reviewQueue, reviewQueue.subjectId],
  [entryPhotos, entryPhotos.entryId],
  [entryTags, entryTags.entryId],
  [outfitEntryItems, outfitEntryItems.entryId],
  [reactions, reactions.entryId],
];

/**
 * What names the runner. The Desk's decisions on them and theirs are here
 * too: its Today counts them.
 */
const byRunner = (): Rows => [
  [reviewQueue, reviewQueue.subjectId],
  [outfitEntries, outfitEntries.userId],
  [runConditions, runConditions.userId],
  [imports, imports.userId],
  [runs, runs.userId],
  [wardrobeItems, wardrobeItems.userId],
  [reactions, reactions.userId],
  [follows, follows.followerId],
  [follows, follows.followeeId],
  [followNotices, followNotices.followerId],
  [followNotices, followNotices.followeeId],
  [notifications, notifications.userId],
  [reports, reports.reporterId],
  [moderationActions, moderationActions.subjectId],
  [moderationActions, moderationActions.subjectOwnerId],
  [accountDeletions, accountDeletions.userId],
];

export async function clearRunner(userId: string): Promise<void> {
  await withLocalDb(async ({ core }) => {
    const entries = core
      .select({ id: outfitEntries.id })
      .from(outfitEntries)
      .where(eq(outfitEntries.userId, userId));
    // Children first: each is found through an entry that is still there.
    for (const [table, column] of byEntry()) {
      await core.delete(table).where(inArray(column, entries));
    }
    for (const [table, column] of byRunner()) {
      await core.delete(table).where(eq(column, userId));
    }
  });
}
