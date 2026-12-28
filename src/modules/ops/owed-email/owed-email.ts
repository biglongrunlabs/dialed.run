/**
 * The handler for an owed email, a runner's or an operator's. Its own
 * sub-module, so the outbox imports none of what a send needs (`email`,
 * `runs`, `safety`), and `runs` and `safety` can import the outbox.
 */
import { eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { outbox } from "../../../db/schema-core";
import type { PrimaryCoreDb } from "../../../env";
import { nowSeconds } from "../../../lib/now";
import type { OutboxMessageOf } from "../../../lib/sql/outbox";
import { captureException } from "../sentry";
import {
  Refused,
  settleOutbox,
  type OutboxDebtOf,
  type OutboxHandler,
  type OutboxHandlers,
} from "../outbox";
import {
  deliverOwedEmail,
  emailDepsFromEnv,
  type EmailDeps,
} from "../../email";
import { reminderEmailSent } from "../../runs";
import { undecidedRequestCount } from "../../safety/reports";
import { mintReceiptConfirmToken } from "../../safety/takedowns";
import { isStillTrue } from "./still-true";

type Db = ReturnType<typeof drizzle>;

type OwedEmailPayload = OutboxMessageOf<"email">["payload"];

type OwedEmailMessage = OwedEmailPayload["email"];

/**
The dedupe key's kind: its text before the first `:`, or all of it.
*/
function dedupeKindOf(dedupeKey: string): string {
  const end = dedupeKey.indexOf(":");
  return end === -1 ? dedupeKey : dedupeKey.slice(0, end);
}

/**
 * SA-L18: a removal request's receipt is owed with its request, not its
 * confirm token, and the token is minted here, as it is sent
 * (`mintReceiptConfirmToken`). A request no longer waiting on a confirm
 * gets its receipt without the link. Any other email goes as owed.
 */
async function withReceiptConfirmToken(
  db: Db,
  email: OwedEmailMessage,
): Promise<OwedEmailMessage> {
  const { template } = email;
  // Only a receipt has the field; one owed before SA-L18 carries its token
  // instead, and goes as owed.
  if (
    !("confirmRequestId" in template) ||
    template.confirmRequestId === undefined
  ) {
    return email;
  }
  const { confirmRequestId, ...rest } = template;
  const confirmToken = await mintReceiptConfirmToken(db, confirmRequestId);
  return { ...email, template: { ...rest, confirmToken } };
}

/**
 * A removal reminder summary counts its undecided requests as it is sent;
 * none left is nothing to send: `undefined`. One read, its still-true check
 * too, so no decision between two reads can send a count of none. Any other
 * email, or a summary naming no requests, goes as owed.
 */
async function withSummaryRecount(
  db: Db,
  { email, requests }: OwedEmailPayload,
): Promise<OwedEmailMessage | undefined> {
  const { template } = email;
  if (requests === undefined || template.kind !== "removal_reminder_summary") {
    return email;
  }
  const count = await undecidedRequestCount(db, requests);
  return count === 0
    ? undefined
    : { ...email, template: { ...template, count } };
}

/**
 * An owed email. The sender has no idempotency key, so the row is marked
 * sent, in one statement, the moment the send lands: a Worker that dies
 * before the delete leaves a row the drain deletes rather than sends again.
 * One that dies between the send and the mark sends twice, and so does one
 * whose mark fails to write: the row stays owed.
 *
 * Each is checked when it is due, not when it was owed (`isStillTrue`). A
 * Strava reminder's day is marked in the same batch as its row, so neither
 * a re-firing drain nor a second debt for the day sends it again.
 */
export function emailHandler(deps: () => EmailDeps): OutboxHandler<"email"> {
  return {
    run: async (db, payload, rowId): Promise<Refused | undefined> => {
      // An email whose state has gone (#1334) — a closure lifted, a
      // deletion kept, a reminder answered — settles like a skipped send:
      // the row goes, nothing is marked.
      if (!(await isStillTrue(db, payload, nowSeconds()))) return;
      const { reminder } = payload;
      const recounted = await withSummaryRecount(db, payload);
      if (recounted === undefined) return;
      const sent = await deliverOwedEmail(
        db,
        await withReceiptConfirmToken(db, recounted),
        deps(),
      );
      if (sent.status === "refused") return new Refused(sent.code);
      if (sent.status === "skipped") return;
      const sentAt = nowSeconds();
      // Due at once, too: the drain's one index range then finds a row
      // whose delete never landed, and deletes it rather than sending.
      const markSent = db
        .update(outbox)
        .set({ sentAt, nextAttemptAt: sentAt, messageId: sent.messageId })
        .where(eq(outbox.id, rowId));
      await db.batch([
        markSent,
        ...(reminder === undefined ? [] : [reminderEmailSent(db, reminder)]),
      ]);
      return undefined;
    },
    // Ids only (law 7): never the address, which is what a report would
    // otherwise carry, and of the dedupe key only its kind (the text
    // before the first `:`), never the rest. The report's `outboxId`
    // names the row.
    context: (payload) => ({
      dedupeKey: dedupeKindOf(payload.dedupeKey),
      template: payload.email.template.kind,
    }),
  };
}

/**
 * The live handler, sending through the platform's sender: every
 * fast path that settles an email, and both email kinds in the drain.
 */
const owedEmailHandler: OutboxHandler<"email"> = emailHandler(emailDepsFromEnv);

export const owedEmailHandlers = {
  email: owedEmailHandler,
  // Design 232: the operators' mail, sent as any email is.
  operator_email: owedEmailHandler,
} satisfies Partial<OutboxHandlers>;

/**
 * An owed email's fast path: `settleOutbox` with the live handler. What a
 * module that owes a runner's email hands its `settle` (`OwedMail`), and
 * the operators' digest its own (`operator_email`).
 */
export function settleOwedEmail(
  db: PrimaryCoreDb,
  debt: OutboxDebtOf<"email"> | OutboxDebtOf<"operator_email">,
  report: typeof captureException = captureException,
): Promise<void> {
  return settleOutbox(db, debt, owedEmailHandlers, report);
}
