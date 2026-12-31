/**
 * Report, hide, review. Two different hides:
 *
 * - **For the reporter, immediately.** W1 promises the entry is hidden from
 *   their feed whatever we decide. The row in `reports` *is* that hide:
 *   the reader's own feed filters out what they have reported.
 * - **For everyone, at the bar.** Enough distinct reporters for the reasons
 *   filed (config, `moderationThresholds`) flips the subject to
 *   `hidden_pending_review`. A person has it to read from the first report
 *   (owner, 2026-12-24), hidden or not. Nothing is removed: a person decides.
 */
import {
  and,
  asc,
  countDistinct,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import {
  entryPhotos,
  outfitEntries,
  reports,
  reviewQueue,
} from "../../../db/schema-core";
import { coreDb, primaryCoreDb } from "../../../env";
import type { PurgeTags } from "../../../lib/cache-tags";
import { qualified } from "../../../lib/sql/qualified";
import { columnWhere, hasRowWhere } from "../../../lib/sql/keyed-read";
import { newUlid } from "../../../lib/ids";
import { nowSeconds } from "../../../lib/now";
import { rowWhere } from "../../../lib/sql/row-where";
import { orSqlNull } from "../../../lib/sql/sql-null";

import { Uncounted } from "../../ops/limits";
import { captureException } from "../../ops/sentry";
import {
  operatorEmailMessage,
  type EmailReceipt,
  type OwableMessage,
  type oweInCoreWhere,
} from "../../ops/outbox";
import {
  hiddenByReport,
  REMOVAL_DUE_SECONDS,
  reasonsOnTheClock,
  storedReportReasons,
  type ReportReason,
  type ReportSubjectType,
} from "../rules";
import { adminUserIds } from "../rules";
import {
  fewestReportersToHide,
  moderationThresholds,
  reportersToHide,
  type ModerationThresholds,
} from "../screening";
import { blockWrites } from "./blocks";
import { ceilingReading } from "../limits";
import { subjectCacheTagsOf } from "../rules";
import {
  subjectAuthorNotice,
  lastToldOutcome,
  reporterIdsOf,
} from "../notices";
import {
  enqueueForReview,
  enqueueUnderBar,
  firstReportHidingAtOnce,
  inThisOpening,
  openedUnderBar,
  reviewUndecided,
} from "../review";
import { heldPhotoStatus, publicPhotoStatus } from "../rules";
import {
  isWithinAtOnceLimit,
  reportRefusalOf,
  stillReportable,
} from "./reportable";

/**
 * Owes an outbox row in the caller's batch: the operators' removal alert.
 * `ops/outbox`'s `oweInCore`, handed in by the server function and the
 * hourly firing.
 */
export type OweEmail = (message: OwableMessage) => BatchItem<"sqlite">;

/**
 * One alert per operator that `subjectId` was reported as an intimate image
 * shared without consent, saying whether that hid it, due 48 hours after `clockFrom`, the first report
 * on the removal's clock (design 136,
 * D-117). Nothing for a subject a report cannot hide, or when no operator
 * is configured.
 */
function removalAlerts(
  owe: OweEmail,
  receipt: EmailReceipt<"removal_due">,
  subjectType: ReportSubjectType,
  subjectId: string,
  { clockFrom, isHidden }: Readonly<{ clockFrom: number; isHidden: boolean }>,
): BatchItem<"sqlite">[] {
  const subject = hiddenByReport[subjectType];
  if (subject === undefined) return [];
  // An operator's mail, drained ahead of every other email (design 232).
  return adminUserIds().map((userId) =>
    owe(
      operatorEmailMessage(
        receipt,
        {
          to: { userId },
          template: {
            kind: "removal_due",
            subject,
            dueAt: clockFrom + REMOVAL_DUE_SECONDS,
            isHidden,
          },
        },
        `removal_due:${subjectType}:${subjectId}:${userId}`,
        // Checked again at the send (#1836): decided since, it goes unsent.
        { reported: { subjectType: subject, subjectId } },
      ),
    ),
  );
}

function db() {
  return coreDb();
}

export interface FileReportInput {
  reporterId: string;
  subjectType: ReportSubjectType;
  subjectId: string;
  reason: ReportReason;
  note?: string | undefined;
  /**
   * W1's "Block them as well". Decided here, not by the caller: a route may
   * not branch, and the block must not land without its report.
   */
  alsoBlock?: boolean | undefined;
}

/**
 * What filing answered (design 232): `filed`, with where the subject
 * stands; `not_found`, a subject that does not exist or the reporter
 * cannot see, which writes nothing; `limited`, past the reporter's
 * reports for the day, which writes nothing either.
 */
export type FileReportResult =
  | {
      readonly status: "filed";
      /**
      Distinct people who reported this subject since it was last approved.
      */
      reporterCount: number;
      /**
       * The subject is at its bar and the limits let it hide. True too for a
       * subject already hidden, and for a profile or a product, which only queue.
       */
      hiddenPendingReview: boolean;
    }
  | { readonly status: "not_found" }
  | { readonly status: "limited" };

/**
 * Files a report, puts its subject in front of a person, and hides it from
 * everyone once enough distinct people have reported it for the reasons filed.
 *
 * **A repeat report is not an error** (law 8b): a replayed POST looks the
 * same as a second submission. The UNIQUE index makes it a no-op that hides,
 * re-opens and owes nothing, so a decision a person made stands against the
 * same reporter's repeat. The one exception is a report that takes the first
 * one's place (`takesPlace`).
 *
 * A subject the reporter cannot see is `not_found` and writes nothing. Past
 * `REPORTS_PER_DAY` a call is `limited`; past `AT_ONCE_HIDES_PER_DAY` a
 * reason that hides at once is still filed, queued and alerted, but hides
 * nothing.
 *
 * **The caller must have gated on `verifiedUserId`** (D-113): the bar counts
 * accounts, and unconfirmed ones cost nothing to make, so without the gate
 * a few of them would be a takedown on demand.
 */
export async function fileReport(
  input: FileReportInput,
  owe: OweEmail,
  purge: PurgeTags,
): Promise<FileReportResult> {
  const repeat = await repeatOf(input);
  if (repeat !== undefined) return repeat;
  const receipt = await reportRefusalOf(primaryCoreDb(), input, nowSeconds());
  if (typeof receipt === "string") return { status: receipt };
  const database = db();
  const reportedAt = nowSeconds();
  const reportId = newUlid();
  const primary = primaryCoreDb();
  // When it was filed, as the row records it: never before the subject's
  // last Approve, nor before what this reporter was last told of it, since
  // neither answered one that lands after them.
  const lastApproved = sql`(select ${qualified(reviewQueue, reviewQueue.approvedAt)} from ${reviewQueue} where ${qualified(reviewQueue, reviewQueue.subjectType)} = ${input.subjectType} and ${qualified(reviewQueue, reviewQueue.subjectId)} = ${input.subjectId})`;
  const filedAt = sql`max(${reportedAt}, coalesce(${lastApproved}, 0), ${lastToldOutcome(input.reporterId, input.subjectId)})`;
  // The row lands only while the subject is still one this reporter may
  // report: the rule `reportRefusalOf` read above, asked again by the
  // statement itself, so a kit made private, a block or a closed account
  // since that read files nothing.
  // batch-unguarded -- a repeat filing changes nothing (`takesPlace`), nor
  // does one whose subject is no longer reportable; the block beside it is
  // held to this report having landed
  const filing = primary
    .insert(reports)
    .select(
      rowWhere(
        reports,
        {
          id: reportId,
          reporterId: input.reporterId,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          reason: input.reason,
          // An absent note is NULL: `rowWhere` gives a column with no
          // value its default, else NULL.
          note: input.note,
          createdAt: filedAt,
        },
        stillReportable(primary, input),
      ),
    )
    // The UNIQUE index is on (reporter, subjectType, subjectId): one report
    // a person of one thing, which is what makes the count below a count of
    // people rather than of clicks. A second changes nothing, unless it
    // takes the first one's place, as filed now: its new id too, since
    // reports are ordered by id (`atOnceReportBefore`).
    .onConflictDoUpdate({
      target: [reports.reporterId, reports.subjectType, reports.subjectId],
      set: {
        id: reportId,
        reason: input.reason,
        note: orSqlNull(input.note),
        createdAt: filedAt,
      },
      setWhere: takesPlace(input.reason),
    })
    .returning({ id: reports.id, createdAt: reports.createdAt });

  // Only a profile can be blocked: `blockWrites` writes nothing for an id
  // with no profile, so a kit's id blocks nobody. In the report's batch,
  // because a retry is a repeat and stops before writing, so a block left out
  // would never be written. Held to this report having landed, so a twin that
  // lost the UNIQUE index blocks nothing either.
  const landed = sql`exists (select 1 from ${reports} where ${reports.id} = ${reportId})`;
  const blocking =
    input.alsoBlock === true
      ? blockWrites(primary, input.reporterId, input.subjectId, landed)
      : [];
  // So does its Review row, opened as under the bar: a person reads every
  // report (owner, 2026-12-24). One that reaches the bar is hidden below,
  // which makes the row say so; a Worker that stops between the two leaves
  // the row waiting for a person, and for the sweep to finish the hide.
  // separate-writes -- a stop between leaves the report and its Review row,
  // waiting for a person, and the sweep finishes a hide the bar asked for
  const [added] = await primary.batch([
    filing,
    enqueueUnderBar(primary, input, {
      onlyIf: landed,
      at: sql`(select ${reports.createdAt} from ${reports} where ${reports.id} = ${reportId})`,
    }),
    ...blocking,
  ]);

  // `added` holds this report, whose time is what the hide below opens the
  // row at, or nothing: a twin's report did first and this is its repeat,
  // which changes nothing, or the subject stopped being one this reporter may
  // report as the filing ran.
  const [filedRow] = added;
  if (filedRow === undefined) {
    return (await repeatOf(input)) ?? { status: "not_found" };
  }

  const filed = await filedReasonsOf(input);
  const reporterCount = filed.length;

  // The reasons set the bar (D-117), from config (`../screening/thresholds`),
  // one person when it is missing: the lowest bar of the reasons filed,
  // whatever order they came in, as the sweep asks.
  if (reporterCount < fewestReportersToHide(filed, moderationThresholds())) {
    return { status: "filed", reporterCount, hiddenPendingReview: false };
  }

  const isAtOnce = reasonsOnTheClock.includes(input.reason);
  const earlier = isAtOnce
    ? await atOnceReportBefore(filedRow.id, input)
    : undefined;
  const canHide = isAtOnce
    ? await isWithinAtOnceLimit(database, input.reporterId, reportedAt)
    : await canHideNow(false, reportedAt);
  const alerts =
    isAtOnce && earlier?.isAlerted !== true
      ? removalAlerts(owe, receipt, input.subjectType, input.subjectId, {
          clockFrom: earlier?.createdAt ?? filedRow.createdAt,
          isHidden: canHide || (await isHiddenAlready(input)),
        })
      : [];
  await hidePendingReview(input.subjectType, input.subjectId, alerts, purge, {
    canHide,
    isAtOnce,
    // The first batch left the row waiting, so one that no longer waits
    // was decided since, and the decision stands. An Approve that did not
    // read this report leaves the row waiting for it (`reopenForUnread`).
    heldTo: sql`(${stillOverTheBar(input)} and ${queueRowIs(input, reviewUndecided())})`,
    at: filedRow.createdAt,
  });
  return { status: "filed", reporterCount, hiddenPendingReview: canHide };
}

/**
 * Whether something else already keeps a kit or a photo from everyone (a
 * removal request, a check, a takedown): what the operators' alert says of
 * a report that hides nothing itself.
 */
async function isHiddenAlready({
  subjectType,
  subjectId,
}: FileReportInput): Promise<boolean> {
  const primary = primaryCoreDb();
  return subjectType === "photo"
    ? hasRowWhere(
        primary,
        entryPhotos,
        entryPhotos.id,
        and(
          eq(entryPhotos.id, subjectId),
          ne(entryPhotos.screenStatus, publicPhotoStatus),
        ),
      )
    : hasRowWhere(
        primary,
        outfitEntries,
        outfitEntries.id,
        and(
          eq(outfitEntries.id, subjectId),
          ne(outfitEntries.moderationStatus, "ok"),
        ),
      );
}

/**
 * The first report of a reason that hides at once filed before `filedId`
 * on its subject, in the Review row's current opening (#1835), or nothing
 * when `filedId` is the first: the removal's 48 hours run from it, as the
 * Desk's do (`firstReportHidingAtOnce`). `isAlerted` when its removal is
 * queued and undecided, since the alert is owed in the batch that queues
 * it; one whose hide never landed left nothing queued, or only the row a
 * report under the bar opened, so the later report owes the alert, with
 * the first one's deadline.
 *
 * "Before" is by id, which is a total order, so of two filed at once at
 * least one is the first and alerts. A subject queued for another reason,
 * whose first such report stopped before its alert, is left to the
 * 40-hour reminder.
 */
async function atOnceReportBefore(
  filedId: string,
  { subjectType, subjectId }: FileReportInput,
): Promise<
  { readonly createdAt: number; readonly isAlerted: boolean } | undefined
> {
  const onSubject = subjectMatches(
    reports.subjectType,
    reports.subjectId,
    subjectType,
    subjectId,
  );
  const [first] = await primaryCoreDb()
    .select({
      createdAt: reports.createdAt,
      undecided: sql<
        number | null
      >`${reviewUndecided()} and not ${openedUnderBar()}`,
    })
    .from(reports)
    .leftJoin(reviewQueue, reportsOnQueueRow())
    .where(
      and(
        onSubject,
        lt(reports.id, filedId),
        inArray(reports.reason, [...reasonsOnTheClock]),
        inThisOpening(),
      ),
    )
    .orderBy(asc(reports.createdAt))
    .limit(1);
  return (
    first && { createdAt: first.createdAt, isAlerted: first.undecided === 1 }
  );
}

/**
 * A repeat of a report this reporter already filed on this subject is
 * answered `filed`, whatever has changed since: a replay of a report that
 * also blocked its subject is not refused for the block it made, and
 * nothing is counted, hidden or re-opened (law 8b). One that takes
 * the first one's place is no repeat (`takesPlace`).
 */
async function repeatOf(
  input: FileReportInput,
): Promise<FileReportResult | undefined> {
  const isRepeat = await hasRowWhere(
    primaryCoreDb(),
    reports,
    reports.id,
    and(
      eq(reports.reporterId, input.reporterId),
      eq(reports.subjectType, input.subjectType),
      eq(reports.subjectId, input.subjectId),
      sql`not ${takesPlace(input.reason)}`,
    ),
  );
  if (!isRepeat) return undefined;
  const filed = await filedReasonsOf(input);
  return {
    status: "filed",
    reporterCount: filed.length,
    hiddenPendingReview: false,
  };
}

/**
 * Whether a report for `reason` takes the place of the one its reporter
 * already filed on the subject, as SQL over `reports`: a reason that hides
 * at once, where the first was not one (owner, 2026-12-24). Nobody was
 * asked about it by the first report, nor by a person's Approve of that
 * one, so it is filed as new: it hides, starts the 48 hours and alerts. A
 * second of the same reason is a repeat, so a press sent twice is one.
 */
function takesPlace(reason: ReportReason): SQL {
  return reasonsOnTheClock.includes(reason)
    ? sql`(${notInArray(reports.reason, [...reasonsOnTheClock])})`
    : sql`0`;
}

export interface ReconcileReport {
  /**
  Subjects found over the threshold whose hide never landed.
  */
  found: number;
  /**
   * Of those, the ones the report breaker let this sweep hide, a profile or
   * a product included though it only queues. Past the breaker's ceiling the
   * rest only queue.
   */
  hidden: number;
}

/**
 * Hides anything that crossed the report threshold and never got hidden
 * (law 8c, the reconciliation half).
 *
 * `fileReport` files the report, counts the reporters and only then hides,
 * and D1 has no transaction over the three. A Worker that stops in between
 * leaves a subject at its bar still visible.
 *
 * **The marker is the Review row.** `hidePendingReview` writes it beside what
 * it decided (the hide, or only the row where the breaker held the hide back),
 * so three states say it never ran for reports that reached the bar:
 *
 * - no queue row at all;
 * - a row still as a report under the bar opened it;
 * - a row a person approved, when the reports filed since number the bar
 *   by themselves. Later than the Approve, not in its second: a hide and
 *   its Approve can share one, and this never re-hides something a person
 *   deliberately let stand. A row settled with no time recorded is left.
 *
 * Bounded: a backlog clears over several hourly runs.
 */
export async function reconcileUnhiddenReports(
  owe: typeof oweInCoreWhere,
  purge: PurgeTags,
  limit = 50,
): Promise<ReconcileReport> {
  // The reports its bar counts (`sinceLastApproved`), which the hide below
  // is held to: any other rule here would find a row each hour that the
  // hide then refuses.
  const queuedUnderBar = and(
    reviewUndecided(),
    openedUnderBar(),
    sinceLastApproved(),
  );
  const reportedSinceApproved = and(
    eq(reviewQueue.status, "approved"),
    gt(reports.createdAt, reviewQueue.resolvedAt),
  );
  const database = db();
  // The first report of a reason that hides at once (design 136), or NULL
  // when there is none: both the second way over the bar and the time the
  // removal's 48 hours started.
  const firstAtOnce = firstReportHidingAtOnce();
  // Over by count: as many reporters as the lowest bar among the reasons
  // actually filed on the subject, as `fileReport` asks (design 232). A
  // reason on the clock is over at its first report, as above.
  const enoughReporters = gte(
    countDistinct(reports.reporterId),
    lowestFiledBar(moderationThresholds()),
  );
  const over = await database
    .select({
      subjectType: reports.subjectType,
      subjectId: reports.subjectId,
      firstAtOnce,
    })
    .from(reports)
    .leftJoin(reviewQueue, reportsOnQueueRow())
    // The three states that say a hide never ran for them (above).
    .where(or(isNull(reviewQueue.id), queuedUnderBar, reportedSinceApproved))
    .groupBy(reports.subjectType, reports.subjectId)
    .having(or(enoughReporters, isNotNull(firstAtOnce)))
    .limit(limit);

  const outcome: ReconcileReport = { found: over.length, hidden: 0 };
  const now = nowSeconds();
  const reconcileOne = async (row: (typeof over)[number]) => {
    const isAtOnce = row.firstAtOnce !== null;
    const canHide = await canHideNow(isAtOnce, now);
    // A person may decide it between that read and this batch, or its owner
    // delete it, and then nothing is hidden, and nobody is told it was.
    const heldTo = sql`(${stillOverTheBar(row)} and ${stillUndecided(row)})`;
    const queued = and(
      subjectMatches(
        reviewQueue.subjectType,
        reviewQueue.subjectId,
        row.subjectType,
        row.subjectId,
      ),
      heldTo,
    );
    // The hide and its alerts are one batch, so a subject found unhidden
    // was never alerted either: owe both now. Its Review row is there by
    // then, whether this batch wrote it or a report did.
    const alerts =
      row.firstAtOnce === null
        ? []
        : removalAlerts(
            (message) =>
              owe(message, { table: reviewQueue, where: sql`${queued}` }),
            new Uncounted("cron"),
            row.subjectType,
            row.subjectId,
            { clockFrom: row.firstAtOnce, isHidden: canHide },
          );
    // Queued is reconciled either way: its row is the marker, so the
    // sweep never comes back to hide what the breaker held back.
    return hidePendingReview(row.subjectType, row.subjectId, alerts, purge, {
      canHide,
      isAtOnce,
      heldTo,
    });
  };
  // One subject's throw costs only that subject (#1337): it is still
  // unhidden, so the next firing finds it again.
  for (const row of over) {
    try {
      outcome.hidden += await reconcileOne(row);
    } catch (error) {
      captureException(error, {
        surface: "report-reconcile",
        subjectType: row.subjectType,
        subjectId: row.subjectId,
      });
    }
  }
  return outcome;
}

/**
 * The lowest bar among a group's filed reasons, as SQL for a `HAVING`
 * over `reports`: each stored reason's bar from the config, spelt into a
 * `CASE` (they are integers the config parsed, not input).
 */
function lowestFiledBar(thresholds: ModerationThresholds | undefined): SQL {
  const bars = storedReportReasons().map((reason) => {
    const bar = sql.raw(String(reportersToHide(reason, thresholds)));
    return sql`when ${reason} then ${bar}`;
  });
  const between = sql` `;
  return sql`min(case ${reports.reason} ${sql.join(bars, between)} end)`;
}

/**
 * The reasons filed on a subject since a person last approved it, one a
 * reporter (the UNIQUE index), so its length is the distinct reporter
 * count. A report from before that Approve was answered by it, so only
 * the reports after it count toward hiding the subject again (owner,
 * 2026-11-21); a subject never approved counts every report.
 */
async function filedReasonsOf(
  subject: ReportedSubject,
): Promise<ReportReason[]> {
  return columnWhere(
    primaryCoreDb(),
    reports,
    reports.reason,
    countedReports(subject),
  );
}

type ReportedSubject = Readonly<{
  subjectType: ReportSubjectType;
  subjectId: string;
}>;

/**
The reports that count toward hiding a subject: those since its last Approve.
*/
function countedReports({
  subjectType,
  subjectId,
}: ReportedSubject): SQL | undefined {
  return and(
    subjectMatches(
      reports.subjectType,
      reports.subjectId,
      subjectType,
      subjectId,
    ),
    sinceLastApproved(),
  );
}

/**
 * A report filed since the last Approve of its subject's Review row, or
 * any report when there was none. Its own second included: times are in
 * whole seconds, and a report in the Approve's second may not have been
 * on the page that approved it.
 */
function sinceLastApproved(): SQL {
  const lastApproved = sql`(select ${reviewQueue.approvedAt} from ${reviewQueue} where ${reportsOnQueueRow()})`;
  return sql`${reports.createdAt} >= coalesce(${lastApproved}, 0)`;
}

/**
 * The bar, asked again as a hide's batch runs: the reports filed since the
 * subject was last approved still number at least the lowest bar among
 * their reasons. An Approve that lands after the count answers the reports
 * before it, and what they leave under the bar hides nothing.
 */
function stillOverTheBar(subject: ReportedSubject): SQL {
  const counted = countedReports(subject);
  // One aggregate row however many reports: no report since leaves the
  // bar NULL, which `coalesce` reads as under it.
  const overTheBar = sql`${countDistinct(reports.reporterId)} >= ${lowestFiledBar(moderationThresholds())}`;
  return sql`coalesce((select ${overTheBar} from ${reports} where ${counted}), 0)`;
}

/**
Whether a subject has a Review row, in the state `which` says.
*/
function queueRowIs(
  { subjectType, subjectId }: ReportedSubject,
  which: SQL,
): SQL {
  return sql`exists (select 1 from ${reviewQueue} where ${qualified(reviewQueue, reviewQueue.subjectType)} = ${subjectType} and ${qualified(reviewQueue, reviewQueue.subjectId)} = ${subjectId} and ${which})`;
}

/**
 * Whether nobody has decided a subject the hourly sweep found, asked again
 * as each statement of its batch runs: it has no Review row, one still
 * waiting, or one approved before its latest report. Whether that row is
 * still unhidden is not asked, since the batch's first statement is what
 * marks it hidden and the rest hold to this too.
 */
function stillUndecided(subject: ReportedSubject): SQL {
  const status = qualified(reviewQueue, reviewQueue.status);
  const reportedSince = sql`(${status} = 'approved' and exists (select 1 from ${reports} where ${qualified(reports, reports.subjectType)} = ${subject.subjectType} and ${qualified(reports, reports.subjectId)} = ${subject.subjectId} and ${qualified(reports, reports.createdAt)} > ${qualified(reviewQueue, reviewQueue.resolvedAt)}))`;
  const decided = sql`not (${reviewUndecided()} or ${reportedSince})`;
  return sql`not ${queueRowIs(subject, decided)}`;
}

/**
 * Joins a queue row to the reports on its subject. The join kind stays the
 * caller's, because it decides which rows survive.
 */
export function reportsOnQueueRow(): SQL | undefined {
  return and(
    eq(reviewQueue.subjectType, reports.subjectType),
    eq(reviewQueue.subjectId, reports.subjectId),
  );
}

/**
 * Erase the note on every report a runner filed, for the purge's batch
 * (owner, 2026-12-11). A note is the reporter's own words, and words can
 * name who wrote them; the report stays, with what was reported and why,
 * which is what the Desk acts on. It finds the reports by their reporter,
 * so it goes before the purge replaces that.
 */
export function forgetReportNotes(
  database: ReturnType<typeof coreDb>,
  reporterId: string,
) {
  return database
    .update(reports)
    .set({ note: orSqlNull(undefined) })
    .where(eq(reports.reporterId, reporterId));
}

/**
 * This type, this id. The columns are arguments so the call site shows which
 * index the query can use: D1 bills rows scanned.
 */
function subjectMatches(
  typeColumn: SQLiteColumn,
  idColumn: SQLiteColumn,
  subjectType: ReportSubjectType,
  subjectId: string,
): SQL | undefined {
  return and(eq(typeColumn, subjectType), eq(idColumn, subjectId));
}

/**
 * How many distinct people have ever reported this subject, reports an
 * Approve has answered included.
 */
export async function distinctReporterCount(
  subjectType: ReportSubjectType,
  subjectId: string,
): Promise<number> {
  const reporters = await reporterIdsOf(db(), subjectType, subjectId);
  // One row per reporter, by the UNIQUE index, so the rows are the count.
  return reporters.length;
}

function reportedBy(
  reporterId: string,
  subjectType: ReportSubjectType,
): SQL | undefined {
  return and(
    eq(reports.reporterId, reporterId),
    eq(reports.subjectType, subjectType),
  );
}

/**
 * The subject ids of one type this viewer has reported. For tests: the
 * feed's own filter is `notReportedBy` in `rules/visibility.ts`.
 */
export async function reportedSubjectIdsFor(
  reporterId: string,
  subjectType: ReportSubjectType,
): Promise<string[]> {
  return columnWhere(
    db(),
    reports,
    reports.subjectId,
    reportedBy(reporterId, subjectType),
  );
}

/**
 * Whether the report breaker lets a subject be hidden now. Always for a
 * reason that hides at once, which only the sweep asks about here: an
 * intimate image's 48 hours outweigh a burst. `fileReport` holds such a
 * report to its reporter's daily limit (`isWithinAtOnceLimit`) instead.
 */
async function canHideNow(isAtOnce: boolean, now: number): Promise<boolean> {
  if (isAtOnce) return true;
  const reading = await ceilingReading(db(), "reports", now);
  return !reading.isOver;
}

/**
 * Flips the subject out of public view and puts it in front of a person.
 *
 * **One batch**: a hide with nothing queued would be a silent, permanent
 * takedown.
 *
 * A profile and a product queue without hiding anything (`hideWritesFor`).
 *
 * **Past the report breaker's ceiling it only queues**: nothing is hidden,
 * so no notice is owed. Hiding and holding the notice back instead would be
 * the silent restriction below.
 *
 * Answers how many it hid: none past that ceiling, nor when a person
 * approved the subject first (`heldTo`).
 */
async function hidePendingReview(
  subjectType: ReportSubjectType,
  subjectId: string,
  alerts: BatchItem<"sqlite">[],
  purge: PurgeTags,
  opening: {
    readonly canHide: boolean;
    readonly isAtOnce: boolean;
    /**
     * What the re-open, the hides and the author's notice still hold to
     * as the batch runs: the subject's bar (`stillOverTheBar`), and its
     * Review row not decided since.
     */
    readonly heldTo: SQL;
    /**
     * The report's own time, which a reopening is stamped with (#1466);
     * the reconcile's opening is its own.
     */
    readonly at?: number | undefined;
  },
): Promise<0 | 1> {
  const { canHide, heldTo } = opening;
  const queueWrite = enqueueForReview(
    primaryCoreDb(),
    {
      subjectType,
      subjectId,
      source: "reports",
      hid: hidAs(opening),
    },
    { reopenOnlyIf: heldTo, at: opening.at },
  ).returning({ id: reviewQueue.id });
  // Queued only, it still owes its alerts (design 232): a person must
  // still look within the 48 hours, and the alert is what says so.
  if (!canHide) {
    await primaryCoreDb().batch([queueWrite, ...alerts]);
    return 0;
  }

  // Read before the batch, which cannot branch: whose it is, for the
  // author's notice that it was hidden (C8, D-145).
  const told = await subjectAuthorNotice(
    primaryCoreDb(),
    "report-hidden",
    subjectType,
    subjectId,
    heldTo,
  );

  // The operators' alerts ride in the same batch (design 136): a hide that
  // starts a 48-hour clock never lands without the email that says so. So
  // does the author's notice: a hide nobody was told of is the silent
  // restriction DSA Art. 17 forbids. That notice asks whether the subject is
  // still shown, so it goes before the hide.
  const [queued] = await primaryCoreDb().batch([
    queueWrite,
    ...told,
    ...hideWritesFor[subjectType](subjectId, heldTo),
    ...alerts,
  ]);
  if (queued.length === 0) return 0;
  // Design 163: a hidden kit leaves the edge now, not within the TTL, and
  // so does a hidden photo's kit, whose page shows it; the purge deletes
  // the photo's public copy too (step 8). A profile and a product hide
  // nothing there (a profile is a ban's to take down).
  purge(await subjectCacheTagsOf(primaryCoreDb(), subjectType, subjectId));
  return 1;
}

/**
 * How an opening records its hide for the reports breaker: 1 where the
 * breaker let it hide, 2 where a reason that hides at once hid it without
 * asking, 0 where it only queued.
 */
function hidAs(opening: {
  readonly canHide: boolean;
  readonly isAtOnce: boolean;
}): 0 | 1 | 2 {
  if (!opening.canHide) return 0;
  return opening.isAtOnce ? 2 : 1;
}

/**
 * The subject's row, unless it is in the one state a report's hide must
 * not overwrite, while the report still holds to `heldTo`.
 */
// fallow-ignore-next-line code-duplication -- a clause over a row's id and status; it rhymes with lib/sql's ownedBy only as an and() of two columns, and this one is not about ownership
function hideableWhere(
  columns: Readonly<{ id: SQLiteColumn; status: SQLiteColumn }>,
  hide: Readonly<{ subjectId: string; notOver: string; heldTo: SQL }>,
): SQL | undefined {
  return and(
    eq(columns.id, hide.subjectId),
    ne(columns.status, hide.notOver),
    hide.heldTo,
  );
}

/**
 * What crossing the bar hides, per subject type. A `Record` keyed by type,
 * so a new subject type is a compile error here rather than a silent no-op.
 */
const hideWritesFor: Record<
  ReportSubjectType,
  (subjectId: string, heldTo: SQL) => BatchItem<"sqlite">[]
> = {
  // Never over `removed`, a copyright takedown's hide (D-130): it is
  // hidden already, and a review's Approve must not be what ends it.
  entry: (subjectId, heldTo) => [
    // batch-unguarded -- a kit a copyright takedown removed is hidden already,
    // and one a moderator decided on since no longer holds to `heldTo`: the
    // re-open and the author's notice beside it are held to the same thing, and
    // the operators' alert is owed even when nothing hides
    db()
      .update(outfitEntries)
      .set({ moderationStatus: "hidden_pending_review" })
      .where(
        hideableWhere(
          { id: outfitEntries.id, status: outfitEntries.moderationStatus },
          { subjectId, notOver: "removed", heldTo },
        ),
      ),
  ],
  // A photo hides as the classifier hides one: `hidden_pending_review` is
  // "not public, a person will look". Entry photos only: nobody but its owner
  // sees a garment's photo, so none is reported.
  photo: (subjectId, heldTo) => [
    // batch-unguarded -- a photo a takedown holds is hidden already, and one a
    // moderator decided on since no longer holds to `heldTo`: the re-open and
    // the author's notice beside it are held to the same thing, and the
    // operators' alert is owed even when nothing hides
    db()
      .update(entryPhotos)
      .set({ screenStatus: "hidden_pending_review" })
      .where(
        hideableWhere(
          { id: entryPhotos.id, status: entryPhotos.screenStatus },
          { subjectId, notOver: heldPhotoStatus, heldTo },
        ),
      ),
  ],
  // These two hide nothing. A profile is a ban decision, a person's call with
  // its own path and notice. A product stays until a reviewer removes it:
  // hiding a shared row on reports alone would take every garment linked to it
  // down too.
  profile: () => [],
  product: () => [],
};

/**
 * Whether this subject is waiting on a person. For tests, so "queued" is
 * observed rather than inferred.
 */
export async function isQueuedForReview(
  subjectType: ReportSubjectType,
  subjectId: string,
): Promise<boolean> {
  return hasRowWhere(
    db(),
    reviewQueue,
    reviewQueue.status,
    and(
      subjectMatches(
        reviewQueue.subjectType,
        reviewQueue.subjectId,
        subjectType,
        subjectId,
      ),
      inArray(reviewQueue.status, ["pending", "reviewing"]),
    ),
  );
}
