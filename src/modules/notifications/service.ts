/**
 * Dedupe is structural: UNIQUE(user_id, kind, subject_id) and an ON CONFLICT
 * clause, so a creator can re-run (law 1).
 */
import {
  and,
  count,
  desc,
  eq,
  isNull,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  notifications,
  outfitEntries,
  runs,
  userProfiles,
} from "../../db/schema-core";
import { newUlid } from "../../lib/ids";
import { qualified } from "../../lib/sql/qualified";
import { orSqlNull } from "../../lib/sql/sql-null";
import { BELL_NUMBER_CAP } from "./bell-cap";
import type { BellState } from "./bell-state";
import type { NotificationsDb } from "./db";
import { nowSeconds } from "../../lib/now";

export type NotificationKind =
  | "kit_reminder"
  | "import_failed"
  | "strava_reminder"
  | "strava_broken"
  | "content_removed"
  | "content_hidden"
  | "content_kept"
  | "report_removed"
  | "report_kept"
  | "photo_missing"
  | "correction_applied"
  | "correction_declined"
  | "followed";

/**
 * What this notification is *about*: the key that makes redelivery
 * idempotent (the row is UNIQUE on user + kind + subject).
 *
 * | kind            | subject                                          |
 * | --------------- | ------------------------------------------------ |
 * | kit_reminder    | the run id                                       |
 * | import_failed   | the import id                                    |
 * | strava_reminder | the Strava activity id (`event.object_id`)       |
 * | strava_broken   | the deauthorization event's time                 |
 * | content_removed | the removed entry, photo or garment's id (SAF-8) |
 * | content_hidden  | the entry or photo a report or automatic         |
 * |                 | screening hid (C8, D-145, D-162)                 |
 * | content_kept    | the reported or held entry or photo a person     |
 * |                 | left up                                          |
 * | report_removed  | what the reporter reported, once removed (C8)    |
 * | report_kept     | what the reporter reported, once left up (C8)    |
 * | photo_missing   | the kit photo or garment the Desk cleared because |
 * |                 | its file never reached storage (D-157)           |
 * | correction_     | the runner's correction, once the Desk applied   |
 * | applied/declined| or declined it (D-163); links to their garment   |
 * | followed        | the bell row's own group id: follows join it     |
 * |                 | while it is unread (R48·131b); links to the      |
 * |                 | follower, or to nobody once it is a group        |
 *
 * A kind with no subject would pass `null`, and SQLite treats NULLs as
 * distinct in a UNIQUE index, so this key would not dedupe it: its guard
 * would have to live at the call site.
 */
export interface NotificationDraft {
  /**
   * When the row lands, when the caller must name that time in the same
   * batch — the reminder email, whose send-time check reads the runner's
   * reminders from its landing on (design 140). Now otherwise.
   */
  createdAt?: number;
  userId: string;
  kind: NotificationKind;
  /**
  Omitted for kinds that have no subject — drizzle writes SQL NULL.
  */
  subjectId?: string;
  /**
   * What the row opens when that is not its subject (`link_id`): the
   * filer's garment for a correction's outcome, the follower for a follow.
   */
  linkId?: string;
  body: string;
}

/**
 * A *statement*, not an awaited call, so a caller can put it in the same
 * `db.batch()` as the write it tells of. Apart, a failure in between leaves
 * a state change nobody was told about.
 */
export function notificationInsert(
  db: NotificationsDb,
  draft: NotificationDraft,
) {
  // batch-unguarded -- a notice already there (UNIQUE on runner, kind and
  // subject) is this one, and nothing beside it hangs on its being new
  return db.insert(notifications).values(rowOf(draft)).onConflictDoNothing();
}

/**
 * A draft to a runner named by id, or by a subquery that finds them as the
 * statement runs.
 */
type ToldTo<Found extends string | SQL<string>> = Omit<
  NotificationDraft,
  "userId" | "subjectId"
> & { readonly userId: Found; readonly subjectId?: Found | string };

function rowOf<Found extends string | SQL<string>>(draft: ToldTo<Found>) {
  return {
    id: newUlid(),
    userId: draft.userId,
    kind: draft.kind,
    subjectId: draft.subjectId,
    linkId: draft.linkId,
    body: draft.body,
    read: false,
    createdAt: draft.createdAt ?? nowSeconds(),
  };
}

/**
 * The insert as a statement that **re-raises** a row already there:
 * unread again, with this body and time. For a notice that can be owed
 * again about the same subject, where `notificationInsert` would swallow
 * the second (C8: a kit approved, reported again and hidden again is told
 * again). Re-runnable all the same: a retry raises the one row again.
 */
export function notificationRaise(
  db: NotificationsDb,
  draft: NotificationDraft,
) {
  const row = rowOf(draft);
  return db
    .insert(notifications)
    .values(row)
    .onConflictDoUpdate({
      target: [
        notifications.userId,
        notifications.kind,
        notifications.subjectId,
      ],
      set: { body: row.body, read: false, createdAt: row.createdAt },
    });
}

/**
 * `notificationInsert`, landing only if `onlyIf` is true when the
 * statement runs: `INSERT … SELECT … WHERE`, as the outbox's
 * `outboxInsertWhere` is, for a batch whose other writes may match
 * nothing (a Review decision that lost a race, SA-L11). A batch cannot
 * branch on its own results, so this is how a notice lands exactly when
 * the change it tells of did.
 */
export function notificationInsertWhere(
  db: NotificationsDb,
  draft: NotificationDraft,
  onlyIf: SQL,
) {
  // batch-unguarded -- it writes nothing when `onlyIf` says the change it
  // tells of did not happen, or when the same notice is already there
  return db
    .insert(notifications)
    .select(selectedRow(rowOf(draft), onlyIf))
    .onConflictDoNothing();
}

/**
 * `notificationRaise`, landing only if `onlyIf` is true when it runs.
 *
 * Given `each`, one notice to every row it finds as the statement runs, so
 * a batch tells people without reading them first. The draft and `onlyIf`
 * may name those rows' columns. SQL can't mint an id, so each notice takes
 * this moment's time and the random part of its row's own ULID.
 */
export function notificationRaiseWhere(
  db: NotificationsDb,
  draft: ToldTo<string | SQL<string>>,
  onlyIf: SQL,
  each?: { readonly from: SQL; readonly rowId: SQL },
) {
  const row = rowOf(draft);
  const id =
    each === undefined
      ? sql`${row.id}`
      : sql`${row.id.slice(0, ULID_TIME)} || substr(${each.rowId}, ${ULID_TIME + 1})`;
  // batch-unguarded -- it writes nothing only when `onlyIf` says the
  // change it tells of did not happen, and then there is nothing to tell
  return db
    .insert(notifications)
    .select(selectedRow({ ...row, id }, onlyIf, each?.from))
    .onConflictDoUpdate({
      target: [
        notifications.userId,
        notifications.kind,
        notifications.subjectId,
      ],
      set: { body: row.body, read: false, createdAt: row.createdAt },
    });
}

/**
 * A row as a one-row `SELECT`, in the table's column order, which is the
 * order drizzle names them in: a column added to the table fails this
 * loudly, as a count mismatch, on the first test that sends a notice.
 * No `FROM` unless given one: the condition is the whole of the `WHERE`.
 */
function selectedRow(
  row: Omit<ReturnType<typeof rowOf<string | SQL<string>>>, "id"> & {
    readonly id: string | SQL;
  },
  onlyIf: SQL,
  from: SQL = sql``,
): SQL {
  return sql`select ${row.id}, ${row.userId}, ${row.kind}, ${orSqlNull(row.subjectId)}, ${row.body}, ${orSqlNull(row.linkId)}, 0, ${row.createdAt} ${from} where ${onlyIf}`;
}

/**
How many of a ULID's characters are its time.
*/
const ULID_TIME = 10;

/**
Standalone form. Only tests call it.
*/
export async function createNotification(
  db: NotificationsDb,
  draft: NotificationDraft,
): Promise<void> {
  await notificationInsert(db, draft);
}

/**
 * The runner's notifications, newest first. `markable` is whether Mark all
 * read would clear the row: it uses mark-all's own predicate, in SQL, so the
 * button and the write cannot disagree.
 */
export async function listNotifications(
  db: NotificationsDb,
  userId: string,
  followerFloor: SQL | undefined,
) {
  const markable = and(eq(notifications.read, false), notOwed(db, userId));
  // SA-M9: a follow row names its follower only while the viewer may see
  // them. The floor is safety's `runnerVisibleToViewer`, handed in by the
  // server function (safety and feed import this module), so a row links
  // exactly when H would open. A row it hides keeps its id and reads no handle.
  const followerProfile = and(
    eq(notifications.kind, "followed"),
    eq(userProfiles.userId, notifications.linkId),
    followerFloor,
  );
  const followRow = sql`${notifications.kind} = 'followed'`;
  // Only what the bell shows and links by. A follow row's follower is
  // its handle now, never their id: a group is told apart by having no
  // one follower, and the id is left out of the row.
  return db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      body: notifications.body,
      read: notifications.read,
      createdAt: notifications.createdAt,
      linkId: sql<
        string | null
      >`(case when ${followRow} then null else ${notifications.linkId} end)`,
      isGroup:
        sql<number>`(${followRow} and ${notifications.linkId} is null)`.mapWith(
          Boolean,
        ),
      markable: sql<number>`coalesce(${markable}, 0)`.mapWith(Boolean),
      // The follower's handle as it is now, for a follow row's link
      // (R48·131c): a handle changes, and the row's body keeps the old one.
      linkHandle: userProfiles.username,
      // The run a kit reminder names, while the runner has it (#2303). A
      // primary-key probe, on those rows alone.
      runId: sql<
        string | null
      >`(case when ${notifications.kind} = 'kit_reminder' then (select ${qualified(runs, runs.id)} from ${runs} where ${qualified(runs, runs.id)} = ${notifications.subjectId} and ${qualified(runs, runs.userId)} = ${userId}) end)`,
    })
    .from(notifications)
    .leftJoin(userProfiles, followerProfile)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(50);
}

export async function unreadNotificationCount(
  db: NotificationsDb,
  userId: string,
): Promise<number> {
  const rows = await db
    .select({ n: count() })
    .from(notifications)
    .where(unreadOf(userId));
  return onlyCount(rows);
}

function onlyCount(rows: readonly { n: number }[]): number {
  // Unreachable fallback: `count()` always answers with exactly one row.
  // It is here because `noUncheckedIndexedAccess` types `rows[0]` as
  // possibly undefined, which is the compiler being right about arrays in
  // general rather than about this query.
  // Stryker disable next-line OptionalChaining
  return rows[0]?.n ?? 0;
}

/**
 * The runs this runner still owes a verdict, **at any age**: no outfit entry
 * (the LEFT JOIN gives NULLs), or one whose verdict is empty.
 *
 * This is `runsAwaitingVerdict`'s set, in SQL a `notInArray` can hold. Runs
 * owns the definition, but it imports this module, so importing it back
 * would be a cycle. `test/notifications.test.ts` pins the two to one set.
 */
function owedRuns(db: NotificationsDb, userId: string) {
  return db
    .select({ id: runs.id })
    .from(runs)
    .leftJoin(outfitEntries, eq(outfitEntries.runId, runs.id))
    .where(and(eq(runs.userId, userId), isNull(outfitEntries.verdict)));
}

/**
This runner's unread rows: what the dot counts, and what mark-all picks from.
*/
function unreadOf(userId: string) {
  return and(eq(notifications.userId, userId), eq(notifications.read, false));
}

/**
 * Reads the runs awaiting a verdict, oldest first, at most `limit` of them
 * — `runsAwaitingVerdict` from modules/runs, bound to this runner by the
 * server function. Handed in rather than imported, because runs imports
 * this module and the reverse would be a cycle.
 */
export type AwaitingVerdict = (limit: number) => Promise<readonly unknown[]>;

/**
 * The bell's two counts. **Its number is the one awaiting set, at any
 * age** (owner, 2026-09-24: DS2's backlog and the bell are the same set),
 * so a run from last month that never got its verdict still counts.
 *
 * The number stops at `9+`, so the set is read one past the cap and no
 * further: ten rows say "more than nine" as well as ten thousand would,
 * and D1 bills the rows it reads.
 */
export async function bellState(
  db: NotificationsDb,
  userId: string,
  awaiting: AwaitingVerdict,
): Promise<BellState> {
  const [unreadCount, owed] = await Promise.all([
    unreadNotificationCount(db, userId),
    awaiting(BELL_NUMBER_CAP + 1),
  ]);
  return { unreadCount, verdictsWaiting: owed.length };
}

/**
 * Marks everything the list showed read **except a verdict still owed**:
 * marking can't clear a to-do. Once the verdict lands, the next mark-all
 * takes its reminder with the rest.
 */
export async function markAllNotificationsRead(
  db: NotificationsDb,
  userId: string,
  through: Readonly<{ createdAt: number; id: string }>,
): Promise<void> {
  // Only what the list showed (#1408): the rows at or below its newest, in
  // the list's own order. A notice that arrived since, or was raised again
  // since (a new time on its old row), stays unread.
  const listed = sql`(${notifications.createdAt}, ${notifications.id}) <= (${through.createdAt}, ${through.id})`;
  await db
    .update(notifications)
    .set({ read: true })
    .where(and(unreadOf(userId), notOwed(db, userId), listed));
}

/**
 * A notification that is not a verdict still owed: any kind but a kit
 * reminder, or a kit reminder whose run has its verdict. What Mark all
 * read may clear, and what the list calls markable.
 */
function notOwed(db: NotificationsDb, userId: string) {
  return or(
    ne(notifications.kind, "kit_reminder"),
    notInArray(notifications.subjectId, owedRuns(db, userId)),
  );
}
