/**
 * The morning digest by email (OPS-11; Operator Screens D5).
 *
 * **Every day, even at zero**, so a missing email is a broken pipeline,
 * never a quiet one. Its numbers are Today's own read (`todayCounts`), so
 * the email and the Desk cannot disagree.
 *
 * To every operator (`ADMIN_USER_IDS`) whose address is confirmed. One whose
 * address is not is skipped, and Today says so (`DIGEST_UNCONFIRMED`).
 */
import type { PrimaryCoreDb } from "../../../env";
import { and, eq, inArray } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { user } from "../../../db/schema-auth";
import { dayLabel, utc } from "../../../lib/dates";
import type { EmailTemplate } from "../../../lib/contracts/email";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { columnWhere } from "../../../lib/sql/keyed-read";
import { nowSeconds } from "../../../lib/now";
import { adminUserIds } from "../../safety/rules";
import {
  claimDayStatement,
  DIGEST_OWED,
  DIGEST_UNCONFIRMED,
  markStatement,
  todayCounts,
  type TodayCounts,
} from "../desk";
import {
  operatorEmailMessage,
  outboxInsert,
  oweFastPathed,
  type OutboxDebtOf,
} from "../outbox";
import { settleOwedEmail } from "../owed-email";
import { captureException } from "../sentry";
import { Uncounted } from "../limits";

type Db = ReturnType<typeof drizzle>;

const HOUR_SECONDS = 3600;

/**
 * D5's email for one morning. The oldest wait is in whole hours, as
 * Today's "Oldest · 19h" counts it.
 */
export function digestTemplate(
  counts: TodayCounts,
  now: number,
): Extract<EmailTemplate, { kind: "digest" }> {
  return {
    kind: "digest",
    day: dayLabel(now, utc()),
    waiting: counts.waiting,
    oldestHours:
      counts.oldestWaitingAt === undefined
        ? undefined
        : Math.floor((now - counts.oldestWaitingAt) / HOUR_SECONDS),
    screenerUnfinished: counts.screenerUnfinished,
    bansThisWeek: counts.bansThisWeek,
    gaveUp: counts.gaveUp,
    outboxBehind: counts.outboxBehind,
  };
}

export interface DigestMail {
  readonly admins: () => readonly string[];
  readonly counts: () => Promise<TodayCounts>;
  /**
   * The digest email's fast path, `settleOwedEmail` live. An operator's
   * mail (design 232), so its row is `operator_email`: drained ahead of a
   * runner's email, and never closed for the sender's refusals.
   */
  readonly settle: (
    db: PrimaryCoreDb,
    debt: OutboxDebtOf<"operator_email">,
    report: typeof captureException,
  ) => Promise<void>;
}

const LIVE: DigestMail = {
  admins: adminUserIds,
  counts: todayCounts,
  settle: settleOwedEmail,
};

/**
 * Which of `userIds` have a confirmed address, by primary key. The send
 * looks the address up again (`modules/email`), so this decides only who
 * is owed one.
 */
async function confirmedOf(
  db: Db,
  userIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const ids = await columnWhere(
    db,
    user,
    user.id,
    // in-list-bounded -- the operators named in ADMIN_USER_IDS, a handful by hand
    and(inArray(user.id, [...userIds]), eq(user.emailVerified, true)),
  );
  return new Set(ids);
}

/**
 * Owe each operator with a confirmed address this morning's digest, in one
 * batch, then send it by the fast path; the drain retries a failed send.
 *
 * **Only to a confirmed address** (OPS-11): the digest says what is waiting
 * at the Desk, and an unproved address may be somebody else's.
 *
 * **Once a day, however often the firing runs.** The outbox's key cannot say
 * so alone, because a sent row is deleted. The day's mark outlives it, and is
 * a guarded claim in the debts' own batch, so a later or overlapping firing
 * writes and sends nothing.
 */
export async function oweDigestEmail(
  db: PrimaryCoreDb,
  mail: DigestMail = LIVE,
  now = nowSeconds(),
): Promise<void> {
  const admins = mail.admins();
  // No operator, nothing to mark: one added later that day is still owed.
  if (admins.length === 0) return;
  const confirmed = await confirmedOf(db, admins);
  const template = digestTemplate(await mail.counts(), now);
  const debts = admins
    .filter((userId) => confirmed.has(userId))
    .map((userId) =>
      // Sent by the fast path below, so its row waits out the grace: a
      // drain in the meantime must not send it too (#1220).
      oweFastPathed(
        operatorEmailMessage(
          new Uncounted("cron"),
          { to: { userId }, template },
          `digest:${template.day}:${userId}`,
        ),
      ),
    );
  const hasSkipped = debts.length < admins.length;
  // The day is claimed in the batch (#1092): two firings that overlap both
  // read "not owed today", and one whose sends had settled before the
  // other's batch landed would mail every operator twice, the outbox's
  // key having nothing left to collapse. The losing claim writes nothing
  // and sends nothing.
  const outcome = await runGuarded(db, [
    ...guarded(db, claimDayStatement(db, DIGEST_OWED, now), "digest-day"),
    ...(hasSkipped ? [markStatement(db, DIGEST_UNCONFIRMED, now)] : []),
    ...debts.map((debt) => outboxInsert(db, debt, now)),
  ]);
  if (!outcome.ok) return;
  // loop-aborts -- `settleOutbox`, the live `settle`, reports a send that
  // fails and never throws, so no operator's mail can cost the next one's
  for (const debt of debts) await mail.settle(db, debt, captureException);
}
