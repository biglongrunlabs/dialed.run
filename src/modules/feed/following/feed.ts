/**
 * Following feed (E1): fanout-on-read, with no feed table
 * (docs/architecture.md, "Feed read paths"). The statement is exported so a
 * test can read its plan.
 */
import {
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";

import {
  entryPhotos,
  entryTags as entryTagsTable,
  follows,
  outfitEntries,
  outfitEntryItems,
  reactions,
  runs,
  sharedAudience,
  userProfiles,
} from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { tallyOf } from "../../../lib/top-by-count";
import {
  garmentNamesByIds,
  observationsForRuns,
  type Conditions,
} from "../conditions";
import { type EntryRunFields, countedUsefulOf } from "../entries";
import { followingCount } from "./follows";
import { captureException } from "../../ops/sentry";
import {
  heldPhotoStatus,
  isUnderReviewForAuthor,
  publicPhotoStatus,
  publiclyVisibleEntry,
} from "../../safety/rules";

export interface FeedCursor {
  createdAt: number;
  id: string;
}

const PAGE_SIZE = 20;

/**
 * Strictly older than the cursor, in `(created_at, id)` order.
 *
 * **The leading `created_at <= ?` is what makes it a seek.** The bare
 * `created_at < ? OR (created_at = ? AND id < ?)` is equivalent, but an OR
 * across two shapes gives the planner no range, and D1's plan read each
 * author's entries from their newest rather than from the cursor — so
 * page k re-read the k − 1 pages before it. With the conjunct, the
 * `entries_user_shared_created` seek starts at the cursor (`feed.test.ts`
 * pins `created_at<?` in the plan).
 */
function feedCursorPredicate(cursor: FeedCursor) {
  return and(
    lte(outfitEntries.createdAt, cursor.createdAt),
    or(
      lt(outfitEntries.createdAt, cursor.createdAt),
      lt(outfitEntries.id, cursor.id),
    ),
  );
}

/**
 * One page of E1: the viewer's own shared entries and those of everyone they
 * follow, newest first.
 *
 * Driven from the authors, each read to at most `limit` entries past the
 * cursor, so the rows scanned scale with who the viewer follows, never with
 * the site. Nothing is lost: the page's newest `limit` are all inside the
 * union of each author's newest `limit`.
 *
 * `CROSS JOIN` is load-bearing: it fixes SQLite's join order. Without it the
 * planner prefers a site-wide index that reads in `ORDER BY` order.
 *
 * The authors are a subquery, not a bound list, which would cross D1's
 * 100-parameter cap as follows grow (R-101). `feed.test.ts` pins the plan.
 *
 * Visibility is in SQL, ahead of the `LIMIT`, told who is looking.
 *
 * The author also sees their own entry under review (D-67). Each author row
 * carries the one `moderation_status` it reads, and only the viewer has a row
 * asking for `hidden_pending_review`, so nobody else's can appear and the
 * status stays an equality in the index seek, where an `IN` would cost each
 * author a sort.
 */
export function followingFeedStatement(
  database: DrizzleD1Database,
  viewerId: string,
  cursor: FeedCursor | undefined,
  limit = PAGE_SIZE,
) {
  type ModerationStatus =
    (typeof outfitEntries.$inferSelect)["moderationStatus"];
  const authors = database
    .select({
      id: follows.followeeId,
      status: sql<ModerationStatus>`'ok'`.as("status"),
    })
    .from(follows)
    .where(eq(follows.followerId, viewerId))
    .unionAll(
      // The viewer as constant rows: `select ? from (select 1)`. Drizzle
      // has no select without a `from`, and borrowing a table for it would
      // make the viewer's own entries depend on a row existing there.
      database
        .select({
          id: sql<string>`${viewerId}`,
          status: sql<ModerationStatus>`'ok'`,
        })
        .from(sql`(select 1)`),
    )
    .unionAll(
      database
        .select({
          id: sql<string>`${viewerId}`,
          status: sql<ModerationStatus>`'hidden_pending_review'`,
        })
        .from(sql`(select 1)`),
    )
    .as("authors");
  const page = alias(outfitEntries, "page");
  // The viewer's under-review row skips the rule for strangers; every
  // other author row goes through it.
  const shownToViewer = or(
    eq(authors.status, "hidden_pending_review"),
    publiclyVisibleEntry(viewerId),
  );
  const authorsNewest = database
    .select({ id: outfitEntries.id })
    .from(outfitEntries)
    .where(
      and(
        eq(outfitEntries.userId, authors.id),
        // SHARED or PUBLIC (D-151), the expression the author's index is
        // partial on, so the seek needs no audience column.
        sharedAudience(outfitEntries.audience),
        eq(outfitEntries.moderationStatus, authors.status),
        shownToViewer,
        cursor ? feedCursorPredicate(cursor) : undefined,
      ),
    )
    .orderBy(desc(outfitEntries.createdAt), desc(outfitEntries.id))
    .limit(limit);
  return database
    .select(getTableColumns(page))
    .from(authors)
    .crossJoin(page)
    .where(inArray(page.id, authorsNewest))
    .orderBy(desc(page.createdAt), desc(page.id))
    .limit(limit);
}

export interface FeedItem extends EntryRunFields {
  entryId: string;
  userId: string;
  createdAt: number;
  itemNames: string[];
  photoKeys: string[];
  tags: string[];
  usefulCount: number;
  /**
  Whether the viewer has already marked this one useful, so the card's
  control starts in the right state (round 22: Useful on the card).
  */
  viewerHasReacted: boolean;
  conditions: Conditions | undefined;
  /**
  The viewer's own entry, hidden from everyone else pending review — the
  card says so (R-62, D-67). Always false on anyone else's: nobody else
  is ever shown one.
  */
  underReview: boolean;
  /**
  The viewer's own post, which says so after its time (the Feed board's
  "E1 Card states": `SAT · 6:30 AM · YOU`).
  */
  isOwn: boolean;
}

export interface FeedPage {
  items: FeedItem[];
  nextCursor: FeedCursor | undefined;
  /**
  How many runners the viewer follows — what decides which tab the feed
  opens on (round 22: zero follows lands on Your conditions) and which
  sentence Following's empty state says.
  */
  followeeCount: number;
}

type Report = typeof captureException;

/**
 * The cards' conditions, or none. **Degrades rather than fails** (law 5):
 * they read the weather cache — another database — after the core batch,
 * so a weather read that throws would otherwise take the whole feed down
 * with it, as the compact line beside it guards against
 * (`consensus/compact-conditions.ts`). The failure goes to Sentry with the
 * viewer, and the cards draw without conditions, as a run with no
 * observation already does.
 */
async function conditionsOrNone(
  runRows: Parameters<typeof observationsForRuns>[0],
  viewerId: string,
  report: Report,
): Promise<Map<string, Conditions>> {
  try {
    return await observationsForRuns(runRows);
  } catch (error) {
    report(error, { userId: viewerId, surface: "following-feed-conditions" });
    return new Map();
  }
}

/**
 * Batches the core-DB hydration reads (CLAUDE.md D1 discipline: db.batch()).
 */
async function hydrateEntries(
  database: DrizzleD1Database,
  entryRows: (typeof outfitEntries.$inferSelect)[],
  viewerId: string,
  report: Report,
): Promise<FeedItem[]> {
  // Equivalent mutant: an empty page produces empty reads and an empty
  // map either way. The return saves a batch of seven queries on every
  // empty feed, which is what a new account sees.
  // Stryker disable next-line ConditionalExpression
  if (entryRows.length === 0) return [];
  const entryIds = entryRows.map((e) => e.id);
  const runIds = entryRows.map((e) => e.runId);
  const userIds = [...new Set(entryRows.map((e) => e.userId))];

  const runsQuery = database
    .select()
    .from(runs)
    .where(inArray(runs.id, runIds));
  const authorsQuery = database
    .select({
      userId: userProfiles.userId,
      username: userProfiles.username,
      timeZone: userProfiles.timeZone,
    })
    .from(userProfiles)
    .where(inArray(userProfiles.userId, userIds));
  const itemsQuery = database
    .select()
    .from(outfitEntryItems)
    .where(inArray(outfitEntryItems.entryId, entryIds));
  // A photo the classifier has not passed is shown to its author and to
  // nobody else, so the condition is per-entry rather than per-page: one
  // feed mixes the viewer's own entries with everyone else's. In SQL,
  // because a row a stranger may not see is a row D1 should not scan.
  // The author sees all but a photo a copyright takedown holds (D-130),
  // as entry detail and the photo route do: they were told it was removed.
  const ownEntryIds = entryRows
    .filter((entry) => entry.userId === viewerId)
    .map((entry) => entry.id);
  const showable = or(
    eq(entryPhotos.screenStatus, publicPhotoStatus),
    and(
      inArray(entryPhotos.entryId, ownEntryIds),
      ne(entryPhotos.screenStatus, heldPhotoStatus),
    ),
  );
  const photosQuery = database
    .select()
    .from(entryPhotos)
    .where(and(inArray(entryPhotos.entryId, entryIds), showable))
    .orderBy(entryPhotos.entryId, entryPhotos.position);
  const tagsQuery = database
    .select()
    .from(entryTagsTable)
    .where(inArray(entryTagsTable.entryId, entryIds));
  const reactionsQuery = database
    .select({ entryId: reactions.entryId })
    .from(reactions)
    .where(countedUsefulOf(inArray(reactions.entryId, entryIds)));
  // Which of these the viewer has marked, so each card's Useful starts in
  // the right state (round 22). Its own read on the same primary key
  // rather than a column on every reaction row: one row per mark, and
  // only the viewer's.
  const markedQuery = database
    .select({ entryId: reactions.entryId })
    .from(reactions)
    .where(
      and(eq(reactions.userId, viewerId), inArray(reactions.entryId, entryIds)),
    );

  const [
    runRows,
    authorRows,
    itemRows,
    photoRows,
    tagRows,
    reactionRows,
    markedRows,
  ] = await database.batch([
    runsQuery,
    authorsQuery,
    itemsQuery,
    photosQuery,
    tagsQuery,
    reactionsQuery,
    markedQuery,
  ]);

  const runsById = new Map(runRows.map((r) => [r.id, r]));
  const authorsById = new Map(authorRows.map((a) => [a.userId, a]));
  const itemIds = [...new Set(itemRows.map((i) => i.itemId))];
  const garmentNameById = await garmentNamesByIds(database, itemIds);

  const observations = await conditionsOrNone(runRows, viewerId, report);

  const usefulCounts = tallyOf(reactionRows.map((row) => row.entryId));
  const reactedByViewer = new Set(markedRows.map((row) => row.entryId));

  return entryRows.map((entry) => {
    const run = runsById.get(entry.runId);
    // photosQuery is ordered by (entryId, position) in SQL, so this filter
    // preserves position order without an in-memory sort.
    const photosForEntry = photoRows.filter((p) => p.entryId === entry.id);
    return {
      entryId: entry.id,
      userId: entry.userId,
      // Equivalent mutant on the optional chains: every entry's author is in
      // the batch, and `Map#get` is only typed as possibly missing. A block
      // pair, because `next-line` covers only one line.
      // Stryker disable OptionalChaining
      authorUsername: authorsById.get(entry.userId)?.username ?? undefined,
      runnerZone: authorsById.get(entry.userId)?.timeZone ?? undefined,
      // Stryker restore OptionalChaining
      runId: entry.runId,
      distanceM: run?.distanceM ?? 0,
      durationS: run?.durationS ?? 0,
      startedAt: run?.startedAt ?? entry.createdAt,
      indoor: run?.indoor ?? false,
      deviceName: run?.deviceName ?? undefined,
      verdict: entry.verdict ?? undefined,
      createdAt: entry.createdAt,
      itemNames: itemRows
        .filter((i) => i.entryId === entry.id)
        .map((i) => garmentNameById.get(i.itemId) ?? "[removed item]"),
      photoKeys: photosForEntry.map((p) => p.photoKey),
      tags: tagRows.filter((t) => t.entryId === entry.id).map((t) => t.tag),
      usefulCount: usefulCounts.get(entry.id) ?? 0,
      viewerHasReacted: reactedByViewer.has(entry.id),
      conditions: run ? observations.get(run.id) : undefined,
      underReview: isUnderReviewForAuthor(entry, viewerId),
      isOwn: entry.userId === viewerId,
    };
  });
}

/**
 * `report` is a parameter so a test can make the conditions read fail and
 * see the report.
 */
export async function followingFeed(
  viewerId: string,
  cursor?: FeedCursor,
  limit = PAGE_SIZE,
  report: Report = captureException,
): Promise<FeedPage> {
  const database = coreDb();
  const [rows, followeeCount] = await Promise.all([
    followingFeedStatement(database, viewerId, cursor, limit + 1),
    followingCount(viewerId),
  ]);
  // in-list-bounded -- one page of the feed: `limit` is PAGE_SIZE unless a test says otherwise
  const page = rows.slice(0, limit);
  const items = await hydrateEntries(database, page, viewerId, report);
  const last = page.at(-1);
  return {
    items,
    followeeCount,
    nextCursor:
      last && rows.length > limit
        ? { createdAt: last.createdAt, id: last.id }
        : undefined,
  };
}
