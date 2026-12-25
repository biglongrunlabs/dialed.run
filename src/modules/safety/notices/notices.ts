/**
 * The notices a report's life owes (C8; D-132, D-145): the author's when a
 * report hides their kit or photo and when a person leaves it up, and the
 * reporter's when a person decides. An automatic hold owes its author the
 * same two (D-162). Each is a bell row, the path a
 * removal's notice already takes, built here as statements for the batch
 * of the change it reports. A read that decides who is told runs first,
 * because a batch cannot branch on its own results.
 *
 * **Suspected CSAM is silent** (D-70): a quarantine owes none of these,
 * which its callers decide by never asking for one.
 */
import { and, eq, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { drizzle } from "drizzle-orm/d1";

import {
  entryPhotos,
  notifications,
  outfitEntries,
  reports,
  reviewQueue,
} from "../../../db/schema-core";
import { columnWhere } from "../../../lib/sql/keyed-read";
import { qualified } from "../../../lib/sql/qualified";
import {
  notificationInsert,
  notificationRaise,
  notificationRaiseWhere,
} from "../../notifications";

import type { ReportSubjectType } from "../rules";
import {
  HIDDEN_NOTICE,
  KEPT_NOTICE,
  REPORT_OUTCOME,
  SCREENING_HIDDEN_NOTICE,
  SCREENING_KEPT_NOTICE,
  type Authored,
  type ReportOutcome,
} from "./notice-copy";
import { heldPhotoStatus } from "../rules";

type Db = ReturnType<typeof drizzle<Record<string, never>>>;

/**
Each outcome's notification kind.
*/
const OUTCOME_KIND = {
  removed: "report_removed",
  kept: "report_kept",
} as const;

function isAuthored(subjectType: ReportSubjectType): subjectType is Authored {
  return subjectType === "entry" || subjectType === "photo";
}

/**
 * Whether a report's hide would newly hide the subject, asked in the batch
 * before the hide: other runners can still see it. One hidden already was
 * told of then, and another report on it is no news (#2288); one a
 * copyright takedown holds (D-130) a report's hide leaves alone.
 */
function stillShown(subjectType: Authored, subjectId: string): SQL {
  return subjectType === "entry"
    ? kitIs(
        subjectId,
        notInArray(outfitEntries.moderationStatus, [
          "hidden_pending_review",
          "removed",
        ]),
      )
    : photoIs(
        subjectId,
        notInArray(entryPhotos.screenStatus, [
          "hidden_pending_review",
          heldPhotoStatus,
        ]),
      );
}

/**
 * Whether the subject is hidden for review, asked in the batch before the
 * decision gives it back. A report that only queued hid nothing and told
 * nobody, so there is nothing to say was left up (#2288).
 */
function hiddenForReview(subjectType: Authored, subjectId: string): SQL {
  return subjectType === "entry"
    ? kitIs(
        subjectId,
        eq(outfitEntries.moderationStatus, "hidden_pending_review"),
      )
    : photoIs(subjectId, eq(entryPhotos.screenStatus, "hidden_pending_review"));
}

function kitIs(entryId: string, status: SQL): SQL {
  return sql`exists (select 1 from ${outfitEntries} where ${and(eq(outfitEntries.id, entryId), status)})`;
}

function photoIs(photoId: string, status: SQL): SQL {
  return sql`exists (select 1 from ${entryPhotos} where ${and(eq(entryPhotos.id, photoId), status)})`;
}

/**
Whose the thing is. Primary-key probes.
*/
const authorOf: Record<
  Authored,
  (db: Db, subjectId: string) => Promise<{ userId: string }[]>
> = {
  entry: (db, subjectId) =>
    db
      .select({ userId: outfitEntries.userId })
      .from(outfitEntries)
      .where(eq(outfitEntries.id, subjectId)),
  photo: (db, subjectId) => photoAuthorWhere(db, subjectId),
};

/**
A notice's condition when its batch has none: always.
*/
const ALWAYS = sql`1`;

/**
 * The author's notices about their reported kit or photo: each one's kind
 * and words, and what has to be true of the subject as its batch runs.
 *
 * - `hidden`: it was hidden, where the caller's condition already says the
 *   batch newly hid it (a removal request's `hid_at`).
 * - `report-hidden`: a report hid it (D-145). It goes **before the hide**
 *   in its batch: after it, nothing is still shown and nobody would be
 *   told.
 * - `kept`: a person left it up. It goes **before the write that gives the
 *   subject back**, since it is owed for what is hidden until then.
 */
function authorNotices() {
  return {
    hidden: {
      kind: "content_hidden",
      words: HIDDEN_NOTICE,
      owed: () => ALWAYS,
    },
    "report-hidden": {
      kind: "content_hidden",
      words: HIDDEN_NOTICE,
      owed: stillShown,
    },
    kept: { kind: "content_kept", words: KEPT_NOTICE, owed: hiddenForReview },
  } as const;
}

/**
 * One of `authorNotices`, raised rather than inserted: a kit can be
 * hidden, left up and hidden again, and each time is owed a notice.
 * Nothing for a profile or a product, which a report never hides. Only the
 * author is read before the batch. Whether they are owed it is asked as
 * the batch runs, with the batch's own condition (`onlyIf`): a kit given
 * back in between and hidden again is a hide its author has not been told
 * of.
 */
export async function subjectAuthorNotice(
  db: Db,
  which: keyof ReturnType<typeof authorNotices>,
  subjectType: ReportSubjectType,
  subjectId: string,
  onlyIf: SQL,
): Promise<BatchItem<"sqlite">[]> {
  if (!isAuthored(subjectType)) return [];
  const { kind, words, owed } = authorNotices()[which];
  const authors = await authorOf[subjectType](db, subjectId);
  return authors.map(({ userId }) =>
    notificationRaiseWhere(
      db,
      { userId, kind, subjectId, body: words[subjectType] },
      sql`(${onlyIf}) and ${owed(subjectType, subjectId)}`,
    ),
  );
}

/**
 * The hide notice to a named author, raised only where `onlyIf` holds in
 * its batch: for a writer that knows the author from its own row and
 * cannot read them from the subject, as a copyright restore that hands
 * a kit to review cannot while the kit still reads as removed.
 */
export function hiddenNoticeTo(
  db: Db,
  author: { readonly userId: string },
  subject: { readonly subjectType: Authored; readonly subjectId: string },
  onlyIf: SQL,
): BatchItem<"sqlite"> {
  return notificationRaiseWhere(
    db,
    {
      userId: author.userId,
      kind: "content_hidden",
      subjectId: subject.subjectId,
      body: HIDDEN_NOTICE[subject.subjectType],
    },
    onlyIf,
  );
}

/**
 * The notices an automatic hold of a kit photo owes its author (D-162):
 * the hide, while the photo is still `pending` (one a report already hid
 * was told then), and the "left it up" on an Approve, while it is still
 * held (a classifier `review`-band row hid nothing and told nobody).
 */
const SCREENING_NOTICES = {
  hidden: {
    kind: "content_hidden",
    status: "pending",
    body: SCREENING_HIDDEN_NOTICE,
  },
  kept: {
    kind: "content_kept",
    status: "hidden_pending_review",
    body: SCREENING_KEPT_NOTICE,
  },
} as const;

/**
 * The hide notice when the uploader is known and the photo row goes in
 * the same batch: a fingerprint hold at upload. Raised, as a report's
 * hide is.
 */
export function screeningHoldNotice(
  db: Db,
  userId: string,
  photoId: string,
): BatchItem<"sqlite"> {
  const { kind, body } = SCREENING_NOTICES.hidden;
  return notificationRaise(db, { userId, kind, subjectId: photoId, body });
}

/**
 * One of the hold's notices, its author read first (`SCREENING_NOTICES`
 * says while which state): a classifier flag's hide, or an Approve's
 * "left it up". Nothing for a photo gone since, or past that state.
 */
export async function screeningNotice(
  db: Db,
  photoId: string,
  which: keyof typeof SCREENING_NOTICES,
  onlyIf: SQL = ALWAYS,
): Promise<BatchItem<"sqlite">[]> {
  const { kind, status, body } = SCREENING_NOTICES[which];
  const authors = await photoAuthorWhere(
    db,
    photoId,
    eq(entryPhotos.screenStatus, status),
  );
  return authors.map(({ userId }) =>
    notificationRaiseWhere(
      db,
      { userId, kind, subjectId: photoId, body },
      onlyIf,
    ),
  );
}

/**
 * A kit photo's author, while `status` holds of the photo when it is
 * given. A primary-key probe.
 */
function photoAuthorWhere(
  db: Db,
  photoId: string,
  status?: SQL,
): Promise<{ userId: string }[]> {
  return db
    .select({ userId: outfitEntries.userId })
    .from(entryPhotos)
    .innerJoin(outfitEntries, eq(outfitEntries.id, entryPhotos.entryId))
    .where(and(eq(entryPhotos.id, photoId), status));
}

/**
 * The author of a kit or photo, as a subquery: for a notice whose batch
 * may give back many subjects, so that none takes a read of its own.
 */
const authorAsSql: Record<Authored, (subjectId: string) => SQL<string>> = {
  entry: (entryId) =>
    sql<string>`(select ${qualified(outfitEntries, outfitEntries.userId)} from ${outfitEntries} where ${qualified(outfitEntries, outfitEntries.id)} = ${entryId})`,
  photo: (photoId) =>
    sql<string>`(select ${qualified(outfitEntries, outfitEntries.userId)} from ${entryPhotos} inner join ${outfitEntries} on ${qualified(outfitEntries, outfitEntries.id)} = ${qualified(entryPhotos, entryPhotos.entryId)} where ${qualified(entryPhotos, entryPhotos.id)} = ${photoId})`,
};

/**
 * The `kept` notice for a subject a declined removal request gives back, the
 * author found as the statement runs. `onlyIf` has to say the subject is
 * there: with no kit there is no author to name.
 */
export function givenBackNotice(
  db: Db,
  subject: { readonly subjectType: Authored; readonly subjectId: string },
  onlyIf: SQL,
): BatchItem<"sqlite"> {
  const { subjectType, subjectId } = subject;
  return notificationRaiseWhere(
    db,
    {
      userId: authorAsSql[subjectType](subjectId),
      kind: "content_kept",
      subjectId,
      body: KEPT_NOTICE[subjectType],
    },
    onlyIf,
  );
}

/**
 * Everyone who reported this subject. The UNIQUE index keeps one report
 * per reporter, so these are people, not clicks.
 */
export function reporterIdsOf(
  db: Db,
  subjectType: ReportSubjectType,
  subjectId: string,
): Promise<string[]> {
  return columnWhere(
    db,
    reports,
    reports.reporterId,
    and(eq(reports.subjectType, subjectType), eq(reports.subjectId, subjectId)),
  );
}

/**
 * When a reporter was last told an outcome on a subject, or 0: a report
 * they file after it is recorded no earlier, so `reporterNotices` never
 * takes the old notice for its answer.
 */
export function lastToldOutcome(userId: string, subjectId: string): SQL {
  return sql`(select coalesce(max(${qualified(notifications, notifications.createdAt)}), 0) from ${notifications} where ${and(eq(notifications.userId, userId), inArray(notifications.kind, Object.values(OUTCOME_KIND)), eq(notifications.subjectId, subjectId))})`;
}

/**
 * Each reporter's notice of the outcome (D-132, DSA Art. 16(5)): one row
 * per reporter, outcome and subject, told once for each report. A retried
 * decision tells nobody twice, nor does one about somebody else's later
 * report; a reporter whose own report is newer than their notice (it took
 * their first one's place) is told again. Times are whole seconds, so one
 * decided in the second its report was filed may be told of the next
 * decision too: a notice too many, never one too few. Given the Review
 * row an Approve settles (`approvedIn`), only a reporter whose report was filed by the
 * Approve that row records, as the batch has just written it, is told: the
 * notices and the count read one moment.
 */
export async function reporterNotices(
  db: Db,
  subjectType: ReportSubjectType,
  subjectId: string,
  outcome: ReportOutcome,
  onlyIf: SQL = ALWAYS,
  approvedIn?: string,
): Promise<BatchItem<"sqlite">[]> {
  const reporters = await reporterIdsOf(db, subjectType, subjectId);
  const approvedAt = sql`(select ${qualified(reviewQueue, reviewQueue.approvedAt)} from ${reviewQueue} where ${qualified(reviewQueue, reviewQueue.id)} = ${approvedIn})`;
  const filedInTime = (userId: string) =>
    approvedIn === undefined
      ? onlyIf
      : sql`${onlyIf} and exists (select 1 from ${reports} where ${and(eq(reports.reporterId, userId), eq(reports.subjectType, subjectType), eq(reports.subjectId, subjectId))} and ${reports.createdAt} <= ${approvedAt})`;
  const kind = OUTCOME_KIND[outcome];
  const untold = (userId: string) =>
    sql`not exists (select 1 from ${notifications} inner join ${reports} on ${and(eq(qualified(reports, reports.reporterId), userId), eq(qualified(reports, reports.subjectType), subjectType), eq(qualified(reports, reports.subjectId), subjectId))} where ${qualified(notifications, notifications.userId)} = ${userId} and ${qualified(notifications, notifications.kind)} = ${kind} and ${qualified(notifications, notifications.subjectId)} = ${subjectId} and ${qualified(notifications, notifications.createdAt)} > ${qualified(reports, reports.createdAt)})`;
  return reporters.map((userId) =>
    notificationRaiseWhere(
      db,
      { userId, kind, subjectId, body: REPORT_OUTCOME[outcome] },
      sql`${filedInTime(userId)} and ${untold(userId)}`,
    ),
  );
}

/**
 * The reporters of the photos on a kit the Desk removed (R-162 b; owner,
 * 2026-10-24): what they reported went with the kit, so each is told
 * "We removed what you reported." of the photo they reported. Read before
 * the batch deletes the photos: the kit's photos (`entry_photos_idempotency`
 * prefix), each joined to its reports (`reports_subject`). Once per
 * reporter and photo, as above.
 */
export async function photoReporterNotices(
  db: Db,
  entryId: string,
): Promise<BatchItem<"sqlite">[]> {
  const reported = await db
    .select({ userId: reports.reporterId, subjectId: reports.subjectId })
    .from(reports)
    .innerJoin(
      entryPhotos,
      and(
        eq(reports.subjectType, "photo"),
        eq(reports.subjectId, entryPhotos.id),
      ),
    )
    .where(eq(entryPhotos.entryId, entryId));
  return reported.map(({ userId, subjectId }) =>
    notificationInsert(db, {
      userId,
      kind: OUTCOME_KIND.removed,
      subjectId,
      body: REPORT_OUTCOME.removed,
    }),
  );
}
