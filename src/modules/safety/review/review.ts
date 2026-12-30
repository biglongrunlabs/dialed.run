/**
 * The review queue: one row per thing awaiting a person, and the guards that
 * keep two open tabs from both resolving it (SA-L11).
 */
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core/query-builders/update";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { drizzle } from "drizzle-orm/d1";

import {
  entryPhotos,
  outfitEntries,
  products,
  reports,
  reviewQueue,
  takedownRequests,
  userProfiles,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb, primaryCoreDb } from "../../../env";
import {
  columnWhere,
  firstRowWhere,
  hasRowWhere,
} from "../../../lib/sql/keyed-read";
import { garmentCategoryLabels } from "../../../lib/contracts";
import { garmentSizeSuffix } from "../../../lib/garment-photo-key";
import type { GarmentCategory } from "../../../lib/contracts/garment-fields";
import { garmentLabel } from "../../../lib/garment-label";
import { inJsonList } from "../../../lib/sql/json-list";
import { qualified } from "../../../lib/sql/qualified";
import { rowWhere } from "../../../lib/sql/row-where";
import { orSqlNull } from "../../../lib/sql/sql-null";
import { newUlid } from "../../../lib/ids";
import { nowSeconds } from "../../../lib/now";

import {
  REMOVAL_DUE_SECONDS,
  reasonsOnTheClock,
  removalDueLabel,
  reportReasonSchema,
} from "../rules";
import type { ReportReason, ReportSubjectType } from "../rules";
import {
  subjectAuthorNotice,
  reporterNotices,
  screeningNotice,
} from "../notices";
import { otherPhotosOf, type OtherPhotos } from "./other-photos";
import { photoMatchesOf, type PhotoMatches } from "./photo-matches";
import { removedMatchesOf, type RemovedImage } from "./removed-fingerprints";
import { heldPhotoStatus, publicPhotoStatus } from "../rules";
import {
  inThisOpening,
  noOtherReportUnread,
  reportHidingAtOnce,
} from "./at-once";
import { requestHolds } from "./request-holds";

function db() {
  return coreDb();
}

export type ReviewSource = (typeof reviewQueue.$inferSelect)["source"];

/**
 * What a queue row can be about, read from the column: everything a runner
 * can report, and a garment's photo, which nobody but its owner sees and
 * so only a check puts here (design 157).
 */
export type ReviewSubjectType =
  (typeof reviewQueue.$inferSelect)["subjectType"];

export type EnqueueInput = Pick<
  typeof reviewQueue.$inferInsert,
  "subjectType" | "subjectId" | "source" | "hid"
>;

/**
 * What `review_queue.hid` holds for an opening made by a report whose
 * subject is under its reporters' bar (owner, 2026-12-24): a person is
 * asked to look, and nothing was hidden. Apart from 0, an opening at the
 * bar that only queued, because the hourly sweep finishes the hide of a
 * row that is still this once its reports reach the bar.
 */
const HID_UNDER_BAR = 3;

/**
 * A queue row only reports under the bar opened, as SQL: no hold, and
 * nothing its author was told of.
 */
export function openedUnderBar(): SQL {
  return sql`${qualified(reviewQueue, reviewQueue.hid)} is ${HID_UNDER_BAR}`;
}

/**
 * The queue write of a report under its subject's bar: a new row, or a
 * settled one opened again, and nothing to a row already waiting, which
 * shows a person every report on its subject. Built, not run, for the
 * report's own batch; `onlyIf` is what the batch holds it to.
 */
export function enqueueUnderBar<TSchema extends Record<string, unknown>>(
  database: DrizzleD1Database<TSchema>,
  subject: Pick<EnqueueInput, "subjectType" | "subjectId">,
  { onlyIf, at }: { readonly onlyIf: SQL; readonly at: number | SQL },
) {
  return enqueueForReview(
    database,
    { ...subject, source: "reports", hid: HID_UNDER_BAR },
    { onlyIf, at, reopenOnlyIf: sql`not ${reviewUndecided()}` },
  );
}

/**
 * The row opened again for the reports its decision did not read: any on
 * the subject filed after the second the deciding page was read, which
 * the decision neither refused for nor answered. A person reads every
 * report (owner, 2026-12-24), so the row waits again, from the first of
 * them, hiding nothing.
 *
 * **The last statement of the decision's batch.** Everything before it
 * holds to the row still settled (`here`), and so does this.
 */
export function reopenForUnread<TSchema extends Record<string, unknown>>(
  database: DrizzleD1Database<TSchema>,
  subject: Pick<EnqueueInput, "subjectType" | "subjectId">,
  { here, readAt }: { readonly here: SQL; readonly readAt: number },
) {
  const unread = sql`from ${reports} where ${qualified(reports, reports.subjectType)} = ${subject.subjectType} and ${qualified(reports, reports.subjectId)} = ${subject.subjectId} and ${filedAfter(readAt)}`;
  return enqueueUnderBar(database, subject, {
    onlyIf: sql`${here} and exists (select 1 ${unread})`,
    at: sql`(select min(${qualified(reports, reports.createdAt)}) ${unread})`,
  });
}

/**
 * Builds the queue write **without executing it**, for the caller's
 * `db.batch()` beside the hide it accompanies. A builder neither awaited nor
 * batched silently does nothing.
 */
export function enqueueForReview<TSchema extends Record<string, unknown>>(
  database: DrizzleD1Database<TSchema>,
  input: EnqueueInput,
  {
    reopenOnlyIf = sql`1`,
    onlyIf = sql`1`,
    at = nowSeconds(),
  }: {
    /**
     * When an existing row may be re-opened; every time, unless given. A
     * stuck photo's escalation (D-157) re-opens only a row settled more
     * than a day ago, so the hourly sweep never undoes a decision just made.
     */
    reopenOnlyIf?: SQL;
    /**
     * Whether the write happens at all, read when the statement runs
     * (design 278): neither a new row nor a re-opening unless it holds. A
     * screening's verdict passes "the photo is still there", so an answer
     * that lands after its runner deleted the photo asks nobody about it.
     */
    onlyIf?: SQL;
    /**
     * The opening's time: now, unless given. A report's opening passes
     * the report's own (#1466), so the removal clock (`inThisOpening`)
     * counts the report that reopened the row even when an Approve
     * landed between its filing and this write; one for reports a
     * decision did not read reads theirs as the statement runs.
     */
    at?: number | SQL | undefined;
  } = {},
) {
  const now = at;
  const stillOpen = sql`${reviewQueue.status} in ('pending', 'reviewing')`;
  const stillCountedHide = sql`(${stillOpen} and ${reviewQueue.hid} = 1)`;
  // An opening the reports breaker counts as a hide keeps the row's hour
  // only when the row was already such a hide; any other keeps it while
  // the row is open. A row opened under the bar never keeps it: what
  // comes after is another reason to look, which a page read before it
  // did not show.
  const keepsOpening =
    input.hid === 1
      ? stillCountedHide
      : sql`(${stillOpen} and not ${openedUnderBar()})`;
  return (
    // batch-unguarded -- it writes nothing only when the caller's `onlyIf`
    // or `reopenOnlyIf` says no review is owed, and then none is
    database
      .insert(reviewQueue)
      .select(
        rowWhere(
          reviewQueue,
          {
            id: newUlid(),
            subjectType: input.subjectType,
            subjectId: input.subjectId,
            source: input.source,
            status: "pending",
            createdAt: now,
            openedAt: now,
            hid: input.hid,
          },
          onlyIf,
        ),
      )
      // UNIQUE(subject_type, subject_id): one decision per subject. Re-opening
      // a resolved row is deliberate: a new report needs a new look.
      .onConflictDoUpdate({
        target: [reviewQueue.subjectType, reviewQueue.subjectId],
        set: {
          status: "pending",
          source: input.source,
          // Reopened now, though created when it first was: the hold
          // breakers count this as a hold (design 164). A row still open
          // keeps its opening, so a later report refuses no decision
          // pending on it by moving it (an Approve is held to the reports
          // that hide at once by the page's read instead, in `decide`),
          // nor moves a counted hide into a later hour, unless this
          // opening is the hide the reports breaker counts and the row was
          // not yet one: that hide is counted in this hour.
          openedAt: sql`(case when ${keepsOpening} then ${reviewQueue.openedAt} else ${now} end)`,
          // This opening's own: whether it hid, or null when the caller
          // does not say (only a report's opening does) — except that a
          // row still open on a hide the reports breaker counted keeps it
          // (`hid` 1), so a later report can bring a row into its count
          // and never take one out.
          hid: sql`(case when ${stillCountedHide} then 1 else ${orSqlNull(input.hid)} end)`,
          // Cleared: a stale reviewer on a pending decision would read as
          // already looked at. `undefined` would silently keep the old values.
          resolvedBy: orSqlNull(undefined),
          resolvedAt: orSqlNull(undefined),
          claimedAt: orSqlNull(undefined),
        },
        setWhere: reopenOnlyIf,
      })
  );
}

/**
 * Closes any open decision about subjects about to be deleted, as `removed`.
 * Built, not run, so it rides in the delete's batch.
 *
 * **Settled rather than deleted:** `reconcileUnhiddenReports` re-queues any
 * subject over the threshold with no queue row, so deleting the row would
 * queue a decision about nothing.
 */
export function settleOpenReviews(
  database: ReturnType<typeof drizzle>,
  subjectType: ReviewSubjectType,
  subjectIds: SQLWrapper | readonly string[],
  settledBy: string,
  /**
   * Settled as something other than `removed`, and only rows some sources
   * opened: a stuck photo's row (D-157) is `approved` by the screening
   * that finally passed it, and a row reports opened is left for a person.
   */
  settled?: {
    as: "approved";
    onlyFrom: readonly ReviewSource[];
  },
) {
  // batch-unguarded -- a subject with no open review settles nothing: this
  // closes whatever is open about rows its batch is deleting, or that a
  // screening just passed, and no statement beside it reads the review
  return database
    .update(reviewQueue)
    .set({
      status: settled?.as ?? "removed",
      resolvedBy: settledBy,
      resolvedAt: nowSeconds(),
      claimedAt: orSqlNull(undefined),
    })
    .where(
      and(
        eq(reviewQueue.subjectType, subjectType),
        inArray(reviewQueue.subjectId, subjectIds),
        inArray(reviewQueue.status, ["pending", "reviewing"]),
        settled === undefined
          ? undefined
          : inArray(reviewQueue.source, settled.onlyFrom),
      ),
    );
}

/**
 * What the reviewer is looking at: a `label` where words are the content,
 * `photoKeys` where pixels are.
 */
export interface QueueSubject {
  label?: string | undefined;
  photoKeys: readonly string[];
  /**
   * A runner whose handle the re-ask flagged and nobody has answered
   * (`username_screen = 'flagged'`): the row offers Rename and Keep, not
   * Remove (D-97).
   */
  handleFlagged?: boolean | undefined;
  /**
   * The handle of the runner whose entry, photo or garment the row is
   * about — what round 29 #3's quiet line under the CSAM second press
   * names ("@n8's account stays open"). Absent for a product or a profile,
   * and for a runner with no handle yet.
   */
  owner?: string | undefined;
  /**
   * A garment photo's row names the garment (round 42 #88): its closet
   * name, category and state in the closet's own words, "Nike Pegasus 41
   * · Shoes · In use". Absent on every other row.
   */
  garmentLine?: string | undefined;
  /**
   * The kit a reported kit's or kit photo's row is about, which the row
   * opens on the Desk (`/desk/kit/$entryId`), where its garments' names
   * are. Absent on every other row, and on a photo whose kit is gone.
   */
  kitId?: string | undefined;
}

export function garmentLineOf(garment: {
  name: string;
  brand: string | null;
  isGeneric: boolean;
  category: GarmentCategory;
  isRetired: boolean;
}): string {
  return [
    garmentLabel(garment),
    garmentCategoryLabels[garment.category],
    garment.isRetired ? "Retired" : "In use",
  ].join(" · ");
}

export interface QueueRow {
  id: string;
  subjectType: ReviewSubjectType;
  subjectId: string;
  source: ReviewSource;
  createdAt: number;
  /**
   * When the row last went in front of a person. A decision sends it back
   * with its source, and is held to both, so a row re-opened since the
   * page was read is left for the page that shows why.
   */
  openedAt: number | null;
  /**
   * When the server read this page, which a decision sends back with the
   * row (`ShownRow`).
   */
  readAt: number;
  /**
   * How many distinct people reported this subject, and why. Zero and empty
   * for a row nobody reported.
   */
  reporterCount: number;
  reasons: readonly ReportReason[];
  /**
   * When the TAKE IT DOWN Act's 48 hours run out (design 136): from the
   * first report of a reason that hides at once in the row's current
   * opening (`inThisOpening`). Absent for any other row.
   */
  dueAt?: number | undefined;
  /**
   * `dueAt` as the row says it ("Due in 31h", "Overdue"), worked out when
   * the page is read rather than as it renders, so the server's render and
   * the browser's agree.
   */
  due?: string | undefined;
  /**
   * The same runner's other photos (D-117, R-145 c), on an entry's or a
   * photo's row that an intimate-image report or a fingerprint match started:
   * the reasonable effort on copies. Absent on every other row.
   */
  otherPhotos?: OtherPhotos | undefined;
  /**
   * Photos from any runner, private included, that match the subject's by
   * fingerprint (D-142, design 146), on the same rows as `otherPhotos`.
   */
  photoMatches?: PhotoMatches | undefined;
  /**
   * On a row a fingerprint match started (D-147, design 152): the removed
   * images the photo is near, nearest first — which, whose, when each was
   * removed and how many bits apart (round 41 #84, round 42). Absent on
   * every other row, and on one whose photo is gone.
   */
  removedMatches?: readonly RemovedImage[] | undefined;
  /**
   * The copies search failed when the page was read, on a row that would
   * have shown its copies: the row says they could not be checked.
   */
  copiesUnchecked?: true;
  subject: QueueSubject;
}

/**
 * A Review row no person has decided: still waiting, or claimed. What the
 * removal reminder and the Removal due alert read, when they owe and again
 * when they send (#1419, #1836). Built on call, not at module scope.
 */
export function reviewUndecided(): SQL {
  return inArray(reviewQueue.status, ["pending", "reviewing"]);
}

/**
 * The first report of a reason that hides at once (design 136), as an
 * aggregate over a subject's reports; NULL when there is none. Built on call,
 * not at module scope.
 *
 * Only reports in the row's current opening count (`inThisOpening`), so a row
 * reopened after an Approve gets a fresh 48 hours. The caller must join
 * `review_queue` to the reports.
 */
export function firstReportHidingAtOnce(): SQL<number | null> {
  const onTheClock = inArray(reports.reason, [...reasonsOnTheClock]);
  return sql<
    number | null
  >`min(case when ${onTheClock} and ${inThisOpening()} then ${reports.createdAt} end)`;
}

/**
 * What is waiting, oldest first, then every row on the removal clock that the
 * page's `limit` cut.
 *
 * **The clock's read takes no bound:** each of its rows is due within 48
 * hours, so none may fall off the page. A `LIMIT` would save nothing, since
 * ordering by an aggregate reads every pending row first.
 */
export async function pendingReviewQueue(options?: {
  readonly limit?: number | undefined;
  readonly copies?: CopiesEffects | undefined;
}): Promise<QueueRow[]> {
  const limit = options?.limit ?? 100;
  const copies = options?.copies ?? {};
  // Before the reads, so every report the page shows was filed by then.
  const readAt = nowSeconds();
  const oldestFirst = asc(reviewQueue.createdAt);
  const mostPressingFirst = asc(firstReportHidingAtOnce());
  const [page, onTheClock] = await Promise.all([
    pendingRows().orderBy(oldestFirst).limit(limit),
    pendingRows(reportHidingAtOnce()).orderBy(mostPressingFirst),
  ]);
  const onThePage = new Set(page.map((row) => row.id));
  const rows = [...page, ...onTheClock.filter((row) => !onThePage.has(row.id))];

  const [subjects, found] = await Promise.all([
    subjectsFor(rows),
    copiesOrUnchecked(rows, copies),
  ]);
  const now = nowSeconds();
  return rows.map((row) => ({
    id: row.id,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    source: row.source,
    createdAt: row.createdAt,
    openedAt: row.openedAt,
    readAt,
    reporterCount: row.reporterCount,
    reasons: reasonsFrom(row.reasons),
    ...removalClock(row.firstAtOnce, now),
    ...copiesOf(row, found),
    subject: subjects.get(`${row.subjectType}:${row.subjectId}`) ?? {
      photoKeys: [],
    },
  }));
}

type Report = (error: unknown, context: Record<string, string>) => void;

/**
 * Where the copies search reports a failure (law 7: the surface alone),
 * and, for a test, what reads it. A caller that names no reporter is not
 * listening: a test that reads the page and nothing else.
 */
export interface CopiesEffects {
  readonly report?: Report;
  readonly read?: typeof readCopies;
}

function unreported(): void {
  // Nothing listens.
}

/**
 * The copies search on its own (law 5): a failure or a timeout leaves
 * every row listed with its deadline, and the rows that would show copies
 * say they could not be checked.
 */
async function copiesOrUnchecked(
  rows: readonly PendingRow[],
  { report = unreported, read = readCopies }: CopiesEffects,
): Promise<Copies | "unchecked"> {
  try {
    return await read(rows);
  } catch (error: unknown) {
    report(error, { surface: "review-copies" });
    return "unchecked";
  }
}

/**
 * The searches for copies of the rows' subjects: the same runner's other
 * photos and any runner's matching ones, on a row `copiesSubjectOf` names, and
 * the removed images near a fingerprint match.
 */
async function readCopies(rows: readonly PendingRow[]) {
  const subjects = rows.flatMap((row) => copiesSubjectOf(row));
  const [others, matches, removed] = await Promise.all([
    otherPhotosOf(db(), subjects),
    photoMatchesOf(db(), subjects),
    removedMatchesOf(
      db(),
      rows
        .filter((row) => row.source === "fingerprint")
        .map((row) => row.subjectId),
    ),
  ]);
  return { others, matches, removed };
}

type Copies = Awaited<ReturnType<typeof readCopies>>;

type PendingRow = Awaited<
  ReturnType<ReturnType<typeof pendingRows>["orderBy"]>
>[number];

/**
 * A row's copies, or, when the search failed, whether it is a row that
 * would have shown them (`copiesUnchecked`).
 */
function copiesOf(
  row: PendingRow,
  found: Copies | "unchecked",
): Pick<
  QueueRow,
  "otherPhotos" | "photoMatches" | "removedMatches" | "copiesUnchecked"
> {
  if (found === "unchecked") {
    const isAboutCopies =
      copiesSubjectOf(row).length > 0 || row.source === "fingerprint";
    return isAboutCopies ? { copiesUnchecked: true } : {};
  }
  return {
    otherPhotos: found.others.get(`${row.subjectType}:${row.subjectId}`),
    photoMatches: found.matches.get(`${row.subjectType}:${row.subjectId}`),
    removedMatches: found.removed.get(row.subjectId),
  };
}

/**
 * Pending rows with their reports, ordered and bounded by the caller. LEFT,
 * because a row nobody reported must still appear. `group_concat` is parsed on
 * the way out (`reasonsFrom`).
 */
function pendingRows(also?: SQL) {
  return db()
    .select({
      id: reviewQueue.id,
      subjectType: reviewQueue.subjectType,
      subjectId: reviewQueue.subjectId,
      source: reviewQueue.source,
      createdAt: reviewQueue.createdAt,
      openedAt: reviewQueue.openedAt,
      reporterCount: sql<number>`count(distinct ${reports.reporterId})`,
      reasons: sql<string | null>`group_concat(distinct ${reports.reason})`,
      firstAtOnce: firstReportHidingAtOnce(),
    })
    .from(reviewQueue)
    .leftJoin(
      reports,
      and(
        eq(reports.subjectType, reviewQueue.subjectType),
        eq(reports.subjectId, reviewQueue.subjectId),
      ),
    )
    .where(and(waitingOnReview(), also))
    .groupBy(reviewQueue.id);
}

/**
 * A row Review shows: pending, and not about a closed account's things,
 * unless it is on the removal clock, which shows whatever its owner's
 * state (owner, 2026-11-22). A row whose subject belongs to a runner
 * whose account is closed leaves the page and its count, and comes back
 * as it was if the account is reopened, so nothing about the row itself
 * is written. A product has no owner, so its rows always show.
 */
function waitingOnReview(): SQL | undefined {
  return and(
    eq(reviewQueue.status, "pending"),
    or(ownerNotClosed(), reportHidingAtOnce()),
  );
}

/**
 * A row whose subject's owner's account is not closed: one any runner
 * owns, or a product, which has none.
 */
export function ownerNotClosed(): SQL {
  const closed = sql`exists (select 1 from ${userProfiles} where ${qualified(userProfiles, userProfiles.userId)} = ${subjectOwner()} and ${qualified(userProfiles, userProfiles.bannedAt)} is not null)`;
  return sql`not ${closed}`;
}

/**
 * Whose a row's subject is, as SQL: the runner for a profile, the kit's
 * author for a kit or one of its photos, the garment's owner for a
 * garment's photo, and NULL for a product. Every column is named with its
 * table, so none binds to the reports joined beside the queue.
 */
export function subjectOwner(): SQL {
  const type = qualified(reviewQueue, reviewQueue.subjectType);
  const id = qualified(reviewQueue, reviewQueue.subjectId);
  const kitAuthor = qualified(outfitEntries, outfitEntries.userId);
  const kitId = qualified(outfitEntries, outfitEntries.id);
  return sql`case ${type}
    when 'profile' then ${id}
    when 'entry' then (select ${kitAuthor} from ${outfitEntries} where ${kitId} = ${id})
    when 'photo' then (select ${kitAuthor} from ${entryPhotos} join ${outfitEntries} on ${kitId} = ${qualified(entryPhotos, entryPhotos.entryId)} where ${qualified(entryPhotos, entryPhotos.id)} = ${id})
    when 'garment' then (select ${qualified(wardrobeItems, wardrobeItems.userId)} from ${wardrobeItems} where ${qualified(wardrobeItems, wardrobeItems.id)} = ${id})
  end`;
}

/**
 * A row an intimate-image report or a fingerprint match (D-147) started, as
 * the subject whose copies it lists (D-117); nothing for any other row. Only
 * an entry or a photo is searched for: a garment's fingerprint row is not.
 */
function copiesSubjectOf(row: {
  subjectType: ReviewSubjectType;
  subjectId: string;
  source: ReviewSource;
  firstAtOnce: number | null;
}) {
  const { subjectType, subjectId } = row;
  const isAboutCopies =
    row.firstAtOnce !== null || row.source === "fingerprint";
  return isAboutCopies && (subjectType === "entry" || subjectType === "photo")
    ? [{ subjectType, subjectId }]
    : [];
}

/**
 * A row's removal clock (design 136): nothing for a row no at-once report
 * started, else when it is due and how that reads now.
 */
function removalClock(
  firstAtOnce: number | null,
  now: number,
): Pick<QueueRow, "dueAt" | "due"> {
  if (firstAtOnce === null) return {};
  const dueAt = firstAtOnce + REMOVAL_DUE_SECONDS;
  return { dueAt, due: removalDueLabel(dueAt, now) };
}

/**
 * The content behind one page of queue rows, in one batch: no read needs
 * another's row first. The owner is joined into the same reads, because the
 * CSAM question names whose account stays open.
 */
async function subjectsFor(
  rows: readonly { subjectType: ReviewSubjectType; subjectId: string }[],
): Promise<Map<string, QueueSubject>> {
  // Every id is offered to every table: `found` is keyed `type:id`, so a
  // lookup that matched the wrong table lands under a key nothing asks for.
  //
  // The ids go as one JSON list a statement (`inJsonList`), not one bound
  // value each: D1 refuses a statement past 100, and the page can be longer
  // than that.
  const subjectIds = rows.map((row) => row.subjectId);
  const database = db();
  const garmentsWithPhoto = and(
    inJsonList(wardrobeItems.id, subjectIds),
    isNotNull(wardrobeItems.photoKey),
  );

  const [
    photoRows,
    entryPhotoRows,
    entryRows,
    profileRows,
    productRows,
    garmentRows,
  ] = await database.batch([
    // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
    database
      .select({
        id: entryPhotos.id,
        // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
        photoKey: entryPhotos.photoKey,
        owner: userProfiles.username,
        // The photo's kit, when it still exists. An expression, not the
        // kit's own column: D1 keys a row by column name, and the kit's is
        // also `id`.
        kitId: sql<
          string | null
        >`case when ${outfitEntries.id} is null then null else ${entryPhotos.entryId} end`,
      })
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
      .from(entryPhotos)
      // LEFT, both: the author is a line of text and the photo is the
      // thing being judged. `entry_photos.entry_id` carries no foreign
      // key, so a photo whose entry has gone is possible — and an inner
      // join would hide the very image the reviewer is asked about,
      // where a left one shows it and simply names nobody.
      .leftJoin(outfitEntries, eq(outfitEntries.id, entryPhotos.entryId))
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
      .leftJoin(userProfiles, eq(userProfiles.userId, outfitEntries.userId))
      .where(inJsonList(entryPhotos.id, subjectIds)),
    database
      .select({
        // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
        entryId: entryPhotos.entryId,
        photoKey: entryPhotos.photoKey,
      })
      .from(entryPhotos)
      .where(inJsonList(entryPhotos.entryId, subjectIds))
      .orderBy(asc(entryPhotos.position)),
    // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
    database
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
      .select({ id: outfitEntries.id, owner: userProfiles.username })
      .from(outfitEntries)
      .leftJoin(userProfiles, eq(userProfiles.userId, outfitEntries.userId))
      .where(inJsonList(outfitEntries.id, subjectIds)),
    database
      .select({
        userId: userProfiles.userId,
        username: userProfiles.username,
        screen: userProfiles.usernameScreen,
      })
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; subjectsFor reads each kind of reported subject from its own table; the entry-owner read matches ops/desk/owner-handles.ts but safety cannot import ops without a cycle (ops/desk/desk.ts imports safety)
      .from(userProfiles)
      .where(inJsonList(userProfiles.userId, subjectIds)),
    database
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(inJsonList(products.id, subjectIds)),
    // A garment's photo (design 157): the card size its owner sees,
    // under the version the row names now.
    database
      .select({
        id: wardrobeItems.id,
        photoKey: sql<string>`${wardrobeItems.photoKey} || ${garmentSizeSuffix("card")}`,
        owner: userProfiles.username,
        name: wardrobeItems.name,
        brand: wardrobeItems.brand,
        productId: wardrobeItems.productId,
        category: wardrobeItems.category,
        retired: wardrobeItems.retired,
      })
      .from(wardrobeItems)
      .leftJoin(userProfiles, eq(userProfiles.userId, wardrobeItems.userId))
      .where(garmentsWithPhoto),
  ]);

  const found = new Map<string, QueueSubject>();
  for (const row of photoRows) {
    found.set(`photo:${row.id}`, {
      photoKeys: [row.photoKey],
      owner: row.owner ?? undefined,
      kitId: row.kitId ?? undefined,
    });
  }
  // Grouped first, so each reported entry is one row of `entryRows` and its
  // photos are a lookup.
  const photosOf = Map.groupBy(entryPhotoRows, (row) => row.entryId);
  for (const row of entryRows) {
    found.set(`entry:${row.id}`, {
      photoKeys: (photosOf.get(row.id) ?? []).map((photo) => photo.photoKey),
      owner: row.owner ?? undefined,
      kitId: row.id,
    });
  }
  for (const row of profileRows) {
    found.set(`profile:${row.userId}`, {
      label: row.username ?? undefined,
      photoKeys: [],
      handleFlagged: row.screen === "flagged",
    });
  }
  for (const row of productRows) {
    found.set(`product:${row.id}`, { label: row.name, photoKeys: [] });
  }
  for (const row of garmentRows) {
    found.set(`garment:${row.id}`, {
      photoKeys: [row.photoKey],
      owner: row.owner ?? undefined,
      garmentLine: garmentLineOf({
        ...row,
        isGeneric: row.productId === null,
        isRetired: row.retired,
      }),
    });
  }
  return found;
}

/**
 * `group_concat`'s comma-joined string as the reasons it stands for. A value
 * that is no known reason is dropped: a reviewer cannot read a blank line.
 */
export function reasonsFrom(concatenated: string | null): ReportReason[] {
  if (concatenated === null) return [];
  return concatenated.split(",").flatMap((value) => {
    const parsed = reportReasonSchema.safeParse(value);
    return parsed.success ? parsed.data : [];
  });
}

/**
 * How many decisions are waiting, for the daily digest and Today: the rows
 * Review shows (`waitingOnReview`).
 */
export async function pendingReviewCount(): Promise<number> {
  const ids = await columnWhere(
    db(),
    reviewQueue,
    reviewQueue.id,
    waitingOnReview(),
  );
  return ids.length;
}

/**
 * Why a photo still pending a day after upload is in the queue (D-157, design
 * 167): storage had nothing to screen, or the classifier has not answered. A
 * pass that finally lands settles exactly these.
 */
export const stuckSources = [
  "missing_file",
  "unscreened",
] as const satisfies readonly ReviewSource[];

/**
 * The sources Today counts as "photos the screener couldn't finish": what
 * it flagged, and what it never screened at all (D-157). A handle the
 * re-check flagged has the first of them too, and is no photo.
 */
const screenerSources = ["classifier", ...stuckSources] as const;

/**
 * The rows Review lists, grouped by whether the screener sent them, with
 * how many and when the oldest arrived: Today's and the digest's figures
 * beside the count, read from the same rows. Grouped rather than one
 * aggregate row, so "nothing waiting" is no row. Built, not run, for the
 * caller's batch.
 */
export function waitingBySource(database: ReturnType<typeof drizzle>) {
  const fromScreener = sql<number>`${and(
    inArray(reviewQueue.source, [...screenerSources]),
    ne(reviewQueue.subjectType, "profile"),
  )}`;
  return database
    .select({
      isScreener: fromScreener.mapWith(Boolean),
      rows: count(),
      // From when it last went in front of a person: a re-opened row keeps
      // the time it was first created. Null only before the column.
      oldest: sql<number>`min(coalesce(${reviewQueue.openedAt}, ${reviewQueue.createdAt}))`,
    })
    .from(reviewQueue)
    .where(waitingOnReview())
    .groupBy(fromScreener);
}

export type ClaimOutcome = "claimed" | "already_taken";

/**
 * Claims a pending row for this reviewer, reporting whether the claim landed
 * (law 2: operate only on rows the update actually claimed).
 *
 * The burst release's (design 164): it claims each row before approving it, so
 * a row decided or re-opened for another cause in the meantime is left alone.
 * A decision from the Review page takes no claim; its batch holds to the row
 * as it read it (`resolveReview`, SA-L11).
 *
 * **The claim expires.** A release that dies between claim and approval would
 * otherwise hide the row from the queue for good, so `claimedAt` stamps it and
 * `releaseStaleClaims` hands it back.
 */
export async function claimForReview(
  queueId: string,
  reviewerId: string,
  source: ReviewSource,
): Promise<ClaimOutcome> {
  const claimed = await db()
    .update(reviewQueue)
    .set({
      status: "reviewing",
      resolvedBy: reviewerId,
      // The claim's expiry clock (`releaseStaleClaims`).
      claimedAt: nowSeconds(),
    })
    .where(
      and(
        eq(reviewQueue.id, queueId),
        eq(reviewQueue.status, "pending"),
        eq(reviewQueue.source, source),
      ),
    )
    .returning({ id: reviewQueue.id });
  return claimed.length > 0 ? "claimed" : "already_taken";
}

/**
 * How long a claim may stand before the queue takes the row back. A burst
 * release claims a row and approves it at once, so a claim this old is one
 * whose release died. It is a lease: the row returns to `pending`.
 */
export const claimLeaseSeconds = 30 * 60;

export interface ReleaseReport {
  released: number;
}

/**
 * Hands back rows whose claim outlived its lease: a burst release that stopped
 * before it approved them. A row in `reviewing` shows in neither
 * `pendingReviewQueue` nor the digest's count, so without this nobody would
 * learn it was waiting.
 *
 * `resolvedBy` is cleared with the status: a pending row that names a reviewer
 * would read as already looked at.
 */
export async function releaseStaleClaims(
  now: number = nowSeconds(),
): Promise<ReleaseReport> {
  const released = await handBack(
    // `lt`, not `lte`: a row claimed exactly on the boundary has held
    // the lease for precisely its length and not longer.
    lt(reviewQueue.claimedAt, now - claimLeaseSeconds),
  );
  return { released: released.length };
}

/**
 * Hands back a claim `reviewerId` took and could not use: a burst release
 * of a row a report reached first. A row decided since, or claimed by
 * someone else, is left to them.
 */
export async function handBackClaim(
  queueId: string,
  reviewerId: string,
): Promise<void> {
  await handBack(
    and(eq(reviewQueue.id, queueId), eq(reviewQueue.resolvedBy, reviewerId)),
  );
}

/**
The claimed rows matching `which`, waiting again as if nobody had looked.
*/
function handBack(which: SQL | undefined) {
  return db()
    .update(reviewQueue)
    .set({
      status: "pending",
      resolvedBy: orSqlNull(undefined),
      claimedAt: orSqlNull(undefined),
    })
    .where(and(eq(reviewQueue.status, "reviewing"), which))
    .returning({ id: reviewQueue.id });
}

/**
 * What a reviewer decided. A quarantine is a Remove that also keeps a copy
 * (task 128 · SAF-5), so for the queue row and a subject safety settles
 * itself — a product, a profile — it is a Remove.
 */
export type ReviewDecision = "approve" | "remove" | "quarantine";

export type ResolveOutcome = "resolved" | "already_resolved" | "not_found";

/**
 * A decision on a flagged handle (D-97, made in `account/handles/handle-review`):
 * the queue's own outcomes; `taken`, where the placeholder Rename drew is
 * held by someone, and the operator presses Rename again; or `moved`,
 * where the handle changed before the rename landed, so nothing was done
 * and the row stays open (R-121).
 */
export type HandleReviewOutcome = ResolveOutcome | "taken" | "moved";

/**
 * What a flagged handle's decision answers the Desk: its outcome, and for
 * `moved` the handle as it is now, which D1's sentence names and its row
 * header re-reads to (round 38 #60).
 */
export type HandleReview =
  | { readonly outcome: Exclude<HandleReviewOutcome, "moved"> }
  | { readonly outcome: "moved"; readonly username: string };

type OpenRow =
  | "not_found"
  | "already_resolved"
  | {
      subjectType: ReviewSubjectType;
      subjectId: string;
      source: ReviewSource;
      /**
       * When it last went in front of a person: a re-open moves it, so a
       * decision made on the row as read lands only while it is unchanged.
       */
      openedAt: number | null;
      /**
       * Whether only reports under the bar opened it, which hid nothing.
       * What makes it otherwise moves its opening, so it holds while the
       * row is as read.
       */
      isUnderBar: boolean;
      /**
       * The row still as read: what a decision's settle holds to
       * (`stillAsShown`), handed with it to account's Keep and Rename and to
       * feed's `clearMissingPhoto`.
       */
      unchanged: SQL;
    };

/**
 * The row this decision is about, or the reason there isn't one: the page says
 * something different for a row already settled and one that is gone. Exported
 * for account's and feed's own queue decisions.
 */
export async function openRow(
  queueId: string,
  shown?: ShownRow,
): Promise<OpenRow> {
  // The primary: the row's state decides the decision's batch (#1362).
  const row = await firstRowWhere(
    primaryCoreDb(),
    reviewQueue,
    eq(reviewQueue.id, queueId),
  );

  if (!row) return "not_found";
  if (row.status === "approved" || row.status === "removed") {
    return "already_resolved";
  }
  // Re-opened since the page that sends the decision was read: that
  // decision was made on another reason for the row, so it is answered as
  // settled and the reloaded page shows the row as it is now.
  if (shown !== undefined && !isAsShown(row, shown)) {
    return "already_resolved";
  }
  return {
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    source: row.source,
    openedAt: row.openedAt,
    isUnderBar: row.hid === HID_UNDER_BAR,
    unchanged: stillAsShown(row),
  };
}

/**
 * The row not re-opened since it was read or shown (SA-L11): what a
 * decision's settle also holds to, so a report that re-opened the row in
 * between is left for a person rather than settled on what was read
 * before it. Account's Keep and Rename and feed's `clearMissingPhoto` get
 * it on the row they read.
 */
function stillAsShown(row: AsShown): SQL {
  return sql`${reviewQueue.openedAt} is ${row.openedAt} and ${reviewQueue.source} = ${row.source}`;
}

/**
 * A row as a Desk page showed it: when it last went in front of a person,
 * and why. A decision sends both back. `openedAt` is in whole seconds, so
 * the source is what tells a re-open in the same second apart.
 */
export interface ShownRow {
  readonly openedAt: number | null;
  readonly source: ReviewSource;
  /**
   * When the server read the page that showed it: an Approve counts the
   * reports from then, and tells "kept" to those filed by then.
   */
  readonly readAt: number;
}

type AsShown = Pick<ShownRow, "openedAt" | "source">;

function isAsShown(row: AsShown, shown: AsShown): boolean {
  return row.openedAt === shown.openedAt && row.source === shown.source;
}

/**
 * The row settled by this decision, in this batch (SA-L11): the settle
 * runs first and lands only on an open row, and every statement after it
 * holds to this. Of two decisions that read the same row, the first batch
 * lands whole and the second writes nothing; two identical ones from one
 * reviewer in one second write the same thing twice. Exported for
 * account's Keep and Rename on a flagged handle.
 */
export function settledHere(
  queueId: string,
  settled: Readonly<{
    reviewerId: string;
    status: "approved" | "removed";
    at: number;
  }>,
): SQL {
  return sql`exists (select 1 from ${reviewQueue} where ${reviewQueue.id} = ${queueId} and ${reviewQueue.status} = ${settled.status} and ${reviewQueue.resolvedBy} = ${settled.reviewerId} and ${reviewQueue.resolvedAt} = ${settled.at})`;
}

/**
 * The subject of a queue row still waiting on a decision, and still as the
 * page showed it, or nothing — for a caller that acts only on open rows and
 * leaves "why not" to `resolveReview`.
 *
 * `heldTo` holds the caller's own batch to the same: its `statement`, in
 * that batch, fails the whole batch when the row was decided or
 * re-opened since this read (it would set the row's status, which may
 * not be empty, to nothing), and `refused` says whether an error is that
 * failure.
 */
export async function openSubject(
  queueId: string,
  shown: ShownRow,
): Promise<OpenSubject | undefined> {
  const openAsShown = and(
    eq(reviewQueue.id, queueId),
    inArray(reviewQueue.status, ["pending", "reviewing"]),
    stillAsShown(shown),
  );
  const row = await firstRowWhere(db(), reviewQueue, openAsShown);
  if (row === undefined) return undefined;
  type Status = (typeof reviewQueue.$inferSelect)["status"];
  const status = sql<Status>`(case when ${openAsShown} then ${reviewQueue.status} else null end)`;
  return {
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    heldTo: {
      statement: db()
        .update(reviewQueue)
        .set({ status })
        .where(eq(reviewQueue.id, queueId)),
      refused: isHoldRefusal,
    },
  };
}

/**
 * Whether an error is the one `openSubject`'s statement fails its batch
 * with: a NOT NULL refusal of `review_queue.status`. Only the parts
 * SQLite's own text keeps are matched, wherever D1 or a wrapper puts
 * them in the message.
 */
function isHoldRefusal(error: unknown): boolean {
  const text = String(error);
  return text.includes("NOT NULL") && text.includes("review_queue.status");
}

interface OpenSubject {
  readonly subjectType: ReviewSubjectType;
  readonly subjectId: string;
  readonly heldTo: {
    readonly statement: BatchItem<"sqlite">;
    readonly refused: (error: unknown) => boolean;
  };
}

/**
 * Applies a decision to an open row and its subject.
 *
 * **One batch:** the queue row and the subject's visibility are one decision,
 * and a failure between them would leave a subject removed with nothing
 * recording why, or approved with the row still open.
 *
 * Approving never restores the audience, because the hide never touched it.
 */
export async function resolveReview(
  queueId: string,
  reviewerId: string,
  decision: ReviewDecision,
  /**
   * The row as the deciding page showed it; nothing for a decision no page
   * showed, which holds to the row as read here.
   */
  shown?: ShownRow,
): Promise<ResolveOutcome> {
  return decide(queueId, reviewerId, decision, shown, false);
}

/**
 * An Approve made as part of a burst release (design 164): the same
 * decision as `resolveReview`'s, except that no person opened the row, so
 * a kit photo it approves goes back to `pending` to be screened again,
 * whatever the row's source.
 */
export async function releaseReview(
  queueId: string,
  reviewerId: string,
): Promise<ResolveOutcome> {
  return decide(queueId, reviewerId, "approve", undefined, true);
}

async function decide(
  queueId: string,
  reviewerId: string,
  decision: ReviewDecision,
  shown: ShownRow | undefined,
  /**
  A burst release of many rows nobody opened, rather than a person's decision on one.
  */
  isRelease: boolean,
): Promise<ResolveOutcome> {
  const row = await openRow(queueId, shown);
  if (typeof row === "string") return row;

  // `as const` keeps `status` a literal type, which `settledHere` asks for.
  const settled = {
    reviewerId,
    status: decision === "approve" ? "approved" : "removed",
    at: nowSeconds(),
  } as const;
  const here = settledHere(queueId, settled);
  // A release tells every reporter, as it did; a person's Approve only
  // those filed by the moment it records.
  const told = await decisionNotices(
    row,
    decision,
    here,
    isRelease ? undefined : queueId,
  );
  const readAt = shown?.readAt ?? settled.at;
  const [settle] = await db().batch([
    // batch-unguarded -- a row another decision settled first, or one changed
    // since it was shown, is not settled: the subject's write and the notices
    // after it are each held to this settle having landed (`here`), and the
    // answer reads `already_resolved`
    reviewResolution(
      db(),
      queueId,
      reviewerId,
      settled.status,
      heldFor(row.unchanged, decision, isRelease ? "release" : shown),
      settled.at,
      isRelease ? "release" : readAt,
    ).returning({ id: reviewQueue.id }),
    // Before the subject's write: an author is told "left up" of what is
    // still hidden when this runs.
    ...told,
    ...subjectWritesFor(row, decision, isRelease, here),
    // Last: what it opens again, the statements above hold to settled.
    ...(isSubjectLeftUp(row, decision)
      ? [reopenForUnread(db(), row, { here, readAt })]
      : []),
  ]);
  return settle.length === 0 ? "already_resolved" : "resolved";
}

/**
 * Whether a decision leaves its subject where people can see it, so that a
 * report it did not read is still worth reading: an Approve, and a
 * profile's Remove, which changes nothing about the profile.
 */
function isSubjectLeftUp(
  row: Exclude<OpenRow, string>,
  decision: ReviewDecision,
): boolean {
  return decision === "approve" || row.subjectType === "profile";
}

/**
 * What a decision's settle holds to: the row as shown, and, for an Approve a
 * page sent, no report of a reason that hides at once filed after the second
 * the page was read: one the page could not have shown. A report of any other
 * reason refuses no decision: the row opens again for it (`reopenForUnread`).
 * A burst release's Approve holds to no such report at all, whenever filed,
 * nor to any report on a row an automatic check opened: a release never
 * approves either.
 */
function heldFor(
  unchanged: SQL,
  decision: ReviewDecision,
  shown: ShownRow | "release" | undefined,
): SQL | undefined {
  if (decision !== "approve" || shown === undefined) return unchanged;
  if (shown === "release") {
    return and(
      unchanged,
      sql`not ${reportHidingAtOnce()}`,
      noOtherReportUnread(),
    );
  }
  return and(
    unchanged,
    sql`not ${reportHidingAtOnce(filedAfter(shown.readAt))}`,
  );
}

/**
 * A report filed after `at`, named by table: inside a read of
 * `review_queue`, which has a `created_at` of its own.
 */
function filedAfter(at: number): SQL {
  return sql`${qualified(reports, reports.createdAt)} > ${at}`;
}

/**
 * Who a decision here tells (C8; D-132, D-145), read before its batch.
 *
 * - **Approve** tells each reporter it stayed up, and — when reports or
 *   automatic screening hid it — its author, whose hide notice promised to
 *   say (D-162). The author of what was reported under the bar was told
 *   nothing, so they are told nothing here.
 * - **Remove of a product** tells its reporters it went. An entry or a
 *   photo reaches here only when `moderateContent` found it gone (its
 *   author deleted it, and we removed nothing), and a profile's Remove
 *   changes nothing about the profile (a ban is separate, and tells them
 *   itself), so neither is told "we removed it".
 * - **A quarantine** tells nobody: suspected CSAM is silent (D-70).
 * - **A garment's photo** tells nobody here: nobody reports one, and its
 *   Remove reaches here only once the photo is gone — the owner's notice
 *   is `feed/moderation/garment-moderation.ts`'s, with the Remove (design 159).
 */
async function decisionNotices(
  row: Exclude<OpenRow, string>,
  decision: ReviewDecision,
  here: SQL,
  /**
  The row whose recorded Approve its "kept" counts to, when it has one.
  */
  approvedIn: string | undefined,
): Promise<BatchItem<"sqlite">[]> {
  const { subjectType, subjectId } = row;
  if (subjectType === "garment") return [];
  if (decision === "approve") {
    const reporters = reporterNotices(
      primaryCoreDb(),
      subjectType,
      subjectId,
      "kept",
      here,
      approvedIn,
    );
    // Not while a removal request still holds it (SA-M23; owner,
    // 2026-11-15): it stays hidden, and the request's own decision is
    // what tells the author.
    const author = await authorKeptNotice(
      row.source,
      subjectType,
      subjectId,
      sql`${here} and ${notHeldByRequest(subjectType, subjectId)} and not ${underBarRow(subjectType, subjectId)}`,
    );
    return [reporters, ...author];
  }
  return decision === "remove" && subjectType === "product"
    ? [
        reporterNotices(
          primaryCoreDb(),
          subjectType,
          subjectId,
          "removed",
          here,
        ),
      ]
    : [];
}

/**
 * Whether a subject's Review row was opened under the bar, asked as a
 * batch runs.
 */
function underBarRow(subjectType: ReviewSubjectType, subjectId: string): SQL {
  return sql`exists (select 1 from ${reviewQueue} where ${and(eq(reviewQueue.subjectType, subjectType), eq(reviewQueue.subjectId, subjectId), openedUnderBar())})`;
}

/**
 * The author's "left it up" an Approve owes, read before its batch: a
 * report's hide's, or an automatic hold's on a kit photo that is still
 * held (D-162). A classifier's `review`-band row never hid anything, and
 * its photo is not held, so its author is told nothing; nor is a
 * garment's owner, whose id `screeningNotice` finds no kit photo for.
 */
async function authorKeptNotice(
  source: ReviewSource,
  subjectType: ReportSubjectType,
  subjectId: string,
  onlyIf: SQL,
): Promise<BatchItem<"sqlite">[]> {
  if (source === "reports") {
    return subjectAuthorNotice(
      primaryCoreDb(),
      "kept",
      subjectType,
      subjectId,
      onlyIf,
    );
  }
  return automaticSources.has(source)
    ? screeningNotice(primaryCoreDb(), subjectId, "kept", onlyIf)
    : [];
}

/**
The queue sources that are an automatic check (C8, Art. 17(3)(c)).
*/
const automaticSources: ReadonlySet<ReviewSource> = new Set([
  "classifier",
  "fingerprint",
]);

/**
 * Whether an automatic check is what brought this subject to a person:
 * its review row came from the classifier, or from a removed image's
 * fingerprint matching a re-upload (D-147) (C8, Art. 17(3)(c)). A row
 * re-opened by reports says `reports`, because reports are then what
 * brought it.
 */
export async function wasFlaggedAutomatically(
  database: ReturnType<typeof drizzle>,
  subjectType: ReviewSubjectType,
  subjectId: string,
): Promise<boolean> {
  return hasRowWhere(
    database,
    reviewQueue,
    reviewQueue.id,
    and(
      eq(reviewQueue.subjectType, subjectType),
      eq(reviewQueue.subjectId, subjectId),
      inArray(reviewQueue.source, [...automaticSources]),
    ),
  );
}

/**
 * The queue row settled as `status`, as a statement for the caller's batch.
 * `onlyIf` holds it back unless the change it records lands in the same batch
 * (R-121). Only an open row is ever settled (SA-L11).
 */
export function reviewResolution(
  database: ReturnType<typeof drizzle>,
  queueId: string,
  reviewerId: string,
  status: "approved" | "removed",
  onlyIf?: SQL,
  at = nowSeconds(),
  /**
   * When the page the decision came from was read, which an Approve's
   * `approved_at` takes; `release` for a burst release, which nobody read
   * the reports to make and which records none.
   */
  readAt: number | "release" = at,
) {
  return database
    .update(reviewQueue)
    .set({
      status,
      resolvedBy: reviewerId,
      resolvedAt: at,
      // The last Approve a person made, which a re-open keeps: only the
      // reports filed after it count toward hiding the subject again. It
      // is the moment the deciding page was read, never later than now
      // nor earlier than the row's opening, whatever the page sent. A
      // Remove leaves it as it was, and so does a burst release.
      ...(status === "approved" &&
        readAt !== "release" && {
          approvedAt: sql<number>`min(${at}, max(${readAt}, coalesce(${reviewQueue.openedAt}, ${readAt})))`,
        }),
      // Settled rows carry no claim. Left set, a resolved row would still
      // look claimed to anything reading the lease.
      claimedAt: orSqlNull(undefined),
    })
    .where(
      and(
        eq(reviewQueue.id, queueId),
        inArray(reviewQueue.status, ["pending", "reviewing"]),
        onlyIf,
      ),
    );
}

/**
 * What a decision does to the subject itself.
 *
 * `profile` is absent on purpose: removing a person is a ban, which has its
 * own path and its own notice, and folding it in here would make "remove"
 * mean two very different things depending on what was reported.
 */
function subjectWritesFor(
  row: Exclude<OpenRow, string>,
  decision: ReviewDecision,
  isRelease: boolean,
  here: SQL,
) {
  return subjectWriters[row.subjectType](
    row.subjectId,
    decision,
    approvedPhotoStatus(row.source, isRelease),
    isLeftPublic(row, decision)
      ? sql`${here} and ${ne(entryPhotos.screenStatus, publicPhotoStatus)}`
      : here,
  );
}

/**
 * Whether an Approve leaves a public photo as it is: one only reports
 * under the bar put in Review was never hidden, and public means it was
 * screened, so there is nothing to screen again. One something else hid
 * meanwhile goes back to be screened, as any other does.
 */
function isLeftPublic(
  row: Exclude<OpenRow, string>,
  decision: ReviewDecision,
): boolean {
  return (
    row.subjectType === "photo" && row.isUnderBar && decision === "approve"
  );
}

/**
 * Keyed by subject type, so a new `ReviewSubjectType` is a compile error here
 * rather than a silent no-op.
 */
const subjectWriters: Record<
  ReviewSubjectType,
  (
    subjectId: string,
    decision: ReviewDecision,
    photoOnApprove: ApprovedPhotoStatus,
    here: SQL,
  ) => BatchItem<"sqlite">[]
> = {
  // Neither entry nor photo moves out of `removed`: that is a copyright
  // takedown's hide (D-130), and only its counter-notice puts it back.
  // Nor out of a hold a pending removal request put on it (SA-M23): the
  // request's decision gives it back or takes it down. (A Remove reaches
  // these two only for a kit or photo already gone, so the guard is
  // Approve's in effect.)
  entry: (subjectId, decision, _photoOnApprove, here) => [
    // batch-unguarded -- the kit moves only where the settle before it landed
    // (`here`); one a copyright takedown removed or a pending removal request
    // holds is theirs to give back, and one deleted since has no row to move
    unlessRequestHolds(
      { table: outfitEntries, subjectType: "entry", subjectId },
      { moderationStatus: onDecision(decision, "ok", "removed") },
      and(ne(outfitEntries.moderationStatus, "removed"), here),
    ),
  ],
  // Hidden products drop out of autocomplete (packet §2).
  product: (subjectId, decision, _photoOnApprove, here) => [
    // batch-unguarded -- the product moves only where the settle before it
    // landed (`here`), and one deleted since has no row to move
    setOnSubject(
      products,
      subjectId,
      { status: onDecision(decision, "active", "hidden") },
      here,
    ),
  ],
  // Deliberately nothing: removing a person is a ban, which has its own
  // path and its own notice.
  profile: () => [],
  // Approve sends a photo back to `pending`, NOT to `pass`: it can reach this
  // queue never having been screened, and `pass` would publish bytes no
  // classifier saw. Remove settles as `flagged`.
  //
  // Two sources publish instead, since a person has now looked: `unscreened`,
  // which the classifier had not answered a day after upload (D-157), so
  // `pending` would only bring it back tomorrow; and `classifier`, which would
  // only get the same answer again. A burst release is an Approve nobody
  // looked at, so it sends either back to `pending`.
  photo: (subjectId, decision, photoOnApprove, here) => [
    // batch-unguarded -- the photo moves only where the settle before it landed
    // (`here`); one a takedown holds or a pending removal request holds is
    // theirs to give back, and one deleted since has no row to move
    unlessRequestHolds(
      { table: entryPhotos, subjectType: "photo", subjectId },
      {
        screenStatus: onDecision(decision, photoOnApprove, "flagged"),
      },
      and(ne(entryPhotos.screenStatus, heldPhotoStatus), here),
    ),
  ],
  // A garment's photo (design 157). Approve clears it: nobody but its
  // owner ever sees it, so `pass` publishes nothing, and it ends the
  // owner's "being checked" band. A Remove or a quarantine is
  // `feed/moderation/garment-moderation.ts`'s (designs 157, 159), which takes the
  // photo off first; safety's own Remove, reached without it, keeps a
  // photo still there hidden (`flagged`) rather than leave it waiting.
  // Only a garment that still has a photo.
  garment: (subjectId, decision, _photoOnApprove, here) => [
    // batch-unguarded -- only where the settle before it landed (`here`), and
    // only a garment that still has a photo: with the photo gone there is
    // nothing to show or hide
    setOnSubject(
      wardrobeItems,
      subjectId,
      { visibility: onDecision(decision, "pass", "flagged") },
      and(isNotNull(wardrobeItems.photoKey), here),
    ),
  ],
};

/**
 * `setOnSubject` for a kit or a photo, a removal request's two subjects:
 * held back while a request holds it (SA-M23), as well as by `onlyIf`.
 */
function unlessRequestHolds<T extends SQLiteTable & { id: SQLiteColumn }>(
  subject: Readonly<{
    table: T;
    subjectType: "entry" | "photo";
    subjectId: string;
  }>,
  values: SQLiteUpdateSetSource<T>,
  onlyIf: SQL | undefined,
): BatchItem<"sqlite"> {
  return setOnSubject(
    subject.table,
    subject.subjectId,
    values,
    and(onlyIf, notHeldByRequest(subject.subjectType, subject.subjectId)),
  );
}

/**
 * No pending removal request holds this kit or photo
 * (`requestHolds`). Any other subject type is never a request's.
 */
function notHeldByRequest(
  subjectType: ReviewSubjectType,
  subjectId: string,
): SQL {
  const names = sql`${qualified(takedownRequests, takedownRequests.subjectType)} = ${subjectType} and ${qualified(takedownRequests, takedownRequests.subjectId)} = ${subjectId}`;
  return sql`not ${requestHolds(names)}`;
}

type ApprovedPhotoStatus = typeof publicPhotoStatus | "pending";

/**
 * Where Approve leaves an entry photo: `pass` when a person approved it
 * and the classifier already answered for it, or had not a day after
 * upload (a `classifier` or an `unscreened` row); `pending` for every
 * other source, and for any row a burst release approves, so the screener
 * still sees it.
 */
function approvedPhotoStatus(
  source: ReviewSource,
  isRelease: boolean,
): ApprovedPhotoStatus {
  return !isRelease && publishedOnApprove.has(source)
    ? publicPhotoStatus
    : "pending";
}

const publishedOnApprove: ReadonlySet<ReviewSource> = new Set([
  "classifier",
  "unscreened",
]);

function setOnSubject<T extends SQLiteTable & { id: SQLiteColumn }>(
  table: T,
  subjectId: string,
  values: SQLiteUpdateSetSource<T>,
  onlyIf?: SQL,
): BatchItem<"sqlite"> {
  return db()
    .update(table)
    .set(values)
    .where(and(eq(table.id, subjectId), onlyIf));
}

function onDecision<T extends string>(
  decision: ReviewDecision,
  approved: T,
  removed: T,
): T {
  return decision === "approve" ? approved : removed;
}
