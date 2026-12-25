/**
 * A queue row on the removal clock, as SQL (SA-L12): read by the burst
 * release, the review queue and the reports. Its own file because
 * `review.ts`, `release.ts` and `withdrawn.ts` all read it.
 */
import { and, inArray, sql, type SQL } from "drizzle-orm";

import { reports, reviewQueue } from "../../../db/schema-core";
import { qualified } from "../../../lib/sql/qualified";
import { reasonsOnTheClock } from "../rules";

/**
 * No report of a reason that hides at once is filed on this queue row's
 * subject (SA-L12): a correlated `NOT EXISTS` over `reports_subject`, for
 * a read of `review_queue`. Such a row is on the removal clock, so the
 * burst release leaves it for a person, and the reports breaker does not
 * count it (that report never asked the breaker). Built on call.
 */
export function noReportHidingAtOnce(): SQL {
  return sql`not ${reportHidingAtOnce()}`;
}

/**
 * No report on this queue row's subject still waits for a person to read
 * it, unless reports are why the row waits: what a burst release of an
 * automatic check's holds asks, since approving the row would answer
 * those reports unread. Counted from the last Approve a person made, not
 * from the row's opening, which a check that opened it after a report
 * moved past it. Over `review_queue`. Built on call.
 */
export function noOtherReportUnread(): SQL {
  const approvedAt = qualified(reviewQueue, reviewQueue.approvedAt);
  return sql`(${qualified(reviewQueue, reviewQueue.source)} = 'reports' or not exists (select 1 from ${reports} where ${qualified(reports, reports.subjectType)} = ${qualified(reviewQueue, reviewQueue.subjectType)} and ${qualified(reports, reports.subjectId)} = ${qualified(reviewQueue, reviewQueue.subjectId)} and ${qualified(reports, reports.createdAt)} > coalesce(${approvedAt}, 0)))`;
}

/**
 * A report of a reason that hides at once is filed on this queue row's
 * subject, in its current opening (`inThisOpening`): the correlated
 * `EXISTS` the line above negates, and what an owner's delete under
 * review keeps a record of (design 232). With `also`, only such a report
 * that also meets each: what refuses an Approve made on a page read
 * before it (`review.ts`).
 */
export function reportHidingAtOnce(...also: readonly SQL[]): SQL {
  // Both sides named by table (`qualified`).
  return sql`exists (select 1 from ${reports} where ${qualified(reports, reports.subjectType)} = ${qualified(reviewQueue, reviewQueue.subjectType)} and ${qualified(reports, reports.subjectId)} = ${qualified(reviewQueue, reviewQueue.subjectId)} and ${and(inArray(reports.reason, reasonsOnTheClock), inThisOpening(), ...also)})`;
}

/**
 * A report filed in its queue row's current opening (#1466): what the
 * removal clock counts, and what puts a row on it. A row a person
 * approved and a later report reopened is a new removal, and the reports
 * the Approve answered are not on its clock.
 *
 * Its boundary is the earlier of the row's last Approve (its own second
 * included, as `fileReport`'s bar counts) and its opening. A report's
 * opening is stamped with the report's own time (`enqueueForReview`'s
 * `at`), and an Approve is never earlier than the opening it decides, so
 * the opening is the earlier only while the row stands as that Approve
 * left it: a report that lands after it is recorded no earlier. With no
 * Approve, or no queue row (a LEFT join that found none), every report
 * counts. Over `reports` and `review_queue`, named by table.
 */
export function inThisOpening(): SQL {
  const approvedAt = qualified(reviewQueue, reviewQueue.approvedAt);
  const openedAt = qualified(reviewQueue, reviewQueue.openedAt);
  return sql`${qualified(reports, reports.createdAt)} >= min(coalesce(${approvedAt}, 0), coalesce(${openedAt}, ${approvedAt}, 0))`;
}
