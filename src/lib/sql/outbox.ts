/**
 * The outbox's wire format (law 9): what a row's `kind` and `payload` may
 * say, parsed on the way out rather than trusted.
 *
 * A row is written by one deploy and drained by another — possibly an
 * older one after a rollback — so the rules are a queue message's: add a
 * kind, never repurpose one; a new payload field is optional; a kind stops
 * being written before it stops being read.
 *
 * **A payload never carries a secret.** It is JSON in a shared table, and
 * the drainer reports failures with context read from it. Anything a kind
 * needs that is sensitive stays where it lives and is looked up by id.
 */
import { z } from "zod";

import {
  emailPayloadSchema,
  RECIPIENT_ID_MAX,
  type EmailPayload,
} from "../contracts/email";
import { removalDue } from "../contracts/email-kinds";
import { rowIdSchema } from "../ids";
import { importFilePrefix } from "../import-file-key";
import { LAST_SECOND, listUpTo, OBJECT_KEY_MAX, textUpTo } from "../sized";
import type { PrimaryCoreDb } from "./d1-session";

/**
 * The most a payload's text holds, each past what a writer makes: an
 * object's key (`OBJECT_KEY_MAX`), a calendar day, and a writer's name
 * for "the same email". That name is the writer's own words around one
 * object's key or one recipient's id, so it is held to the longest id a
 * deploy could have named and as much again as a key.
 */
const DAY_MAX = 32;
export const DEDUPE_KEY_MAX = RECIPIENT_ID_MAX + OBJECT_KEY_MAX;

/**
 * At most this many requests a reminder summary names, for the send to
 * count again (#1467). An outbox row holds at most 2 MB, and a request's
 * id is 26 characters, so this is far inside it; a firing past it names
 * none, and its summary goes as owed, with its count.
 */
export const SUMMARY_NAMES_AT_MOST = 1000;

function outboxKind<K extends string, S extends z.ZodRawShape>(
  kind: K,
  payload: S,
) {
  return z.object({ kind: z.literal(kind), payload: z.object(payload) });
}

/**
 * Clear what a garment's photo prefix holds beyond the photo its row names
 * (nothing, once the photo is removed or the garment deleted) — or, with no
 * `itemId`, every garment prefix a runner has, which is the shape account
 * deletion asks for. The runner's id is part of the payload because it is
 * part of the prefix — a drain can only ever touch that runner's own
 * objects.
 */
const photoDelete = outboxKind("photo_delete", {
  userId: rowIdSchema,
  itemId: rowIdSchema.optional(),
});

/**
 * Clear what an entry's photo prefix holds beyond what its rows name; with no
 * `entryId`, every entry a runner posted, which account deletion asks for.
 * Reconciled against the rows, because the rows that named the keys are
 * deleted in the batch that owes this.
 */
const entryMediaDelete = z.object({
  kind: z.literal("entry_media_delete"),
  payload: z.object({
    userId: rowIdSchema,
    entryId: rowIdSchema.optional(),
  }),
});

/**
 * One run-file upload to delete (a GPX or FIT track, which carries the route a
 * runner ran from their door). The key is named because a deleted run's
 * `imports` row, which held it, goes in the batch that owes this. It must sit
 * under the runner's own prefix, so a drain can only ever reach their objects.
 */
const importFileKey = z
  .object({
    userId: rowIdSchema,
    key: textUpTo(OBJECT_KEY_MAX).min(1),
  })
  .refine((payload) =>
    payload.key.startsWith(importFilePrefix(payload.userId)),
  );

const importFileDelete = z.object({
  kind: z.literal("import_file_delete"),
  payload: importFileKey,
});

/**
 * Delete a failed import's run file 30 days after it failed. No fast path
 * works it; the daily drain does.
 *
 * Its own kind rather than a held `import_file_delete`: a due one of those is
 * a fast path that failed, which the digest reports, where this is the
 * schedule arriving, which it does not (`scheduledOutboxKinds`).
 */
const importFileExpire = z.object({
  kind: z.literal("import_file_expire"),
  payload: importFileKey,
});

/**
 * Which Strava reminder an owed email is (design 140): the runner, when
 * the reminder that owed it landed — its bell row's `created_at` — and the
 * runner's calendar day. A second reminder that day takes the row over and
 * leaves this as it was, so the email stands for every reminder from that
 * landing on, not for one bell row.
 */
const reminderEmailRefSchema = z.object({
  userId: rowIdSchema,
  landedAt: z.number().int().lte(LAST_SECOND),
  day: textUpTo(DAY_MAX).min(1),
});

export type ReminderEmailRef = z.infer<typeof reminderEmailRefSchema>;

/**
 * Which undecided removal an operator's email is about: a `/takedown` request
 * by its id, or a report's Review row by its id. Checked at the send by
 * safety's `isRemovalUndecided`, so one decided since goes unsent.
 *
 * `approvedAt` names a Review row's opening: its last Approve when the email
 * was owed, null for none. A row approved and reopened since is a new removal,
 * so the old one's email goes unsent. Optional, so an earlier deploy's row
 * still parses (law 9).
 */
const removalRefSchema = z.object({
  kind: z.enum(["request", "report"]),
  id: rowIdSchema,
  approvedAt: z.number().int().lte(LAST_SECOND).nullable().optional(),
});

export type RemovalRef = z.infer<typeof removalRefSchema>;

/**
 * The reported subject an operator's Removal due alert is about (#1836).
 * By subject, not by its Review row's id: the alert is owed in the batch
 * that makes or reopens that row, so the id is not known when the payload
 * is built.
 */
const reportedRefSchema = z.object({
  // What the `removal_due` email itself can name. Lazy, so the email kind
  // is built on use and its mutants are not static (design 283).
  subjectType: z.lazy(() => removalDue().shape.subject),
  subjectId: rowIdSchema,
});

export type ReportedRef = z.infer<typeof reportedRefSchema>;

/**
 * An email owed by the write it follows, so the two commit together (law 8c)
 * and the drain retries a send that failed.
 *
 * `dedupeKey` is the caller's name for "the same email": a second debt with it
 * is the same row, and **the first payload stays**. The second takes over only
 * the id and when it is due (ops' `outboxInsert`), so two reminders landing at
 * once send one email, saying what the first owed.
 */
const emailFields = {
  dedupeKey: textUpTo(DEDUPE_KEY_MAX).min(1),
  /**
   * The removal a reminder is about (`removal_reminder`, #1419), or the
   * request an alert is (`removal_requested`, #1836). Optional,
   * so a row an earlier deploy wrote still parses (law 9), and goes as
   * owed. On both email kinds, whose one handler checks it.
   */
  removal: removalRefSchema.optional(),
  /**
   * The subject a Removal due alert is about (`removal_due`, #1836): once
   * its Review row is decided, the alert goes unsent. A field of its own
   * rather than a third kind of `removal`, which an older deploy, after a
   * rollback, would refuse; this one it drops, and sends as owed (law 9).
   */
  reported: reportedRefSchema.optional(),
  /**
   * The removal requests a reminder summary counts
   * (`removal_reminder_summary`, #1467), by id: at the send it is owed
   * only while one is still undecided, and says how many are. Optional,
   * so an earlier deploy's summary still parses (law 9), and goes as
   * owed, with its count.
   */
  requests: listUpTo(rowIdSchema, SUMMARY_NAMES_AT_MOST).optional(),
  email: z.unknown().transform((value, context): EmailPayload => {
    // A fresh build on every row, never this union's own copy (design
    // 283): the email schemas are built on use, so their mutants are not
    // static. It accepts and returns what `emailPayloadSchema()` does.
    const parsed = emailPayloadSchema().safeParse(value);
    if (!parsed.success) {
      // One issue that carries the payload schema's own message: any issue
      // fails the row, and `readOutboxRow` reports none of them.
      context.addIssue(parsed.error.message);
      return z.NEVER;
    }
    return parsed.data;
  }),
};

const email = z.object({
  kind: z.literal("email"),
  payload: z.object({
    ...emailFields,
    reminder: reminderEmailRefSchema.optional(),
    /**
     * Which occurrence of a state the email was owed for, where the state
     * alone can't tell: a deletion's `purge_after`, a closure's `banned_at`.
     * So the notice of a deletion the runner kept does not go for one they
     * asked for later. Checked at send by the email's kind (ops'
     * `isStillTrue`), which also says what a row without it checks (law 9).
     */
    generation: z.number().int().lte(LAST_SECOND).optional(),
  }),
});

/**
 * An email to the operators (design 232): a removal's 48-hour alert, its
 * 40-hour reminder, a removal request's alert, the takedown valve's.
 * Its own kind so that its own cap is drained first, ahead of every other
 * email, and nothing a visitor can cause to be mailed waits in front of
 * it. Sent as `email` is; scheduled, so a row is due at once for the next
 * drain — except the morning digest's, which its own fast path sends, and
 * whose row waits out the fast path's grace (ops' `oweFastPathed`, #1220).
 */
const operatorEmail = z.object({
  kind: z.literal("operator_email"),
  payload: z.object(emailFields),
});

/**
 * Link a newly confirmed runner's typed garments to the shared products
 * (design 133, decision D-113 Q1). An unconfirmed runner's garments save
 * with no product; the confirmation owes this in its own batch, so the
 * debt lands exactly when the address is confirmed. No fast path works
 * it — the link is `closet`'s, which the confirmation's module cannot
 * import — so the hourly drain does, with the Worker entry's wiring.
 */
const productLink = z.object({
  kind: z.literal("product_link"),
  payload: z.object({ userId: rowIdSchema }),
});

/**
 * Delete a deleted run's band (C1): its `manual_conditions` row, which is
 * in `DIALED_WEATHER`, so no batch that deletes the run can reach it (law
 * 8c). The run's delete owes this in its own batch, and only for a run
 * that was the runner's: the run id is the whole of what it deletes by, so
 * the writer is what keeps it to the runner's own. The runner's id is only
 * for the debt's key and the report a failure files.
 */
const manualConditionsDelete = outboxKind("manual_conditions_delete", {
  userId: rowIdSchema,
  runId: rowIdSchema,
});

const outboxMessageSchema = z.discriminatedUnion("kind", [
  photoDelete,
  entryMediaDelete,
  importFileDelete,
  importFileExpire,
  // Before `email`: the daily drain works kinds in this order.
  operatorEmail,
  email,
  productLink,
  manualConditionsDelete,
]);

export type OutboxMessage = z.infer<typeof outboxMessageSchema>;
export type OutboxKind = OutboxMessage["kind"];
export type OutboxMessageOf<K extends OutboxKind> = Extract<
  OutboxMessage,
  { kind: K }
>;

/**
Every kind this build can drain, read from the union rather than listed.
*/
export const outboxKinds: readonly OutboxKind[] =
  outboxMessageSchema.options.map((option) => option.shape.kind.value);

/**
 * Kinds whose rows are due by design rather than by a failure: no fast path
 * works them, except the morning digest's `operator_email`. So a row the drain
 * finds due is the schedule, not a debt someone failed to pay. The drain
 * settles them without a digest line; one that does not settle is reported
 * like any other.
 */
export const scheduledOutboxKinds: readonly OutboxKind[] = [
  "import_file_expire",
  // Never a fast path's (D-113 Q1): the drain is the only worker it has.
  "product_link",
  // Due at once, for the next drain (design 232): every one but the
  // morning digest's, whose writer settles it by a fast path and owes it
  // with the grace (ops' `oweFastPathed`, #1220).
  "operator_email",
];

/**
 * The debt's identity: a second enqueue of the same key is the same row. A
 * `photo_delete` or `entry_media_delete` reconciles a whole prefix against the
 * rows, so one covers every change to it, and `*` is everything of that
 * runner's. An email's key is its writer's to name.
 */
export function dedupeKeyFor(message: OutboxMessage): string {
  switch (message.kind) {
    case "photo_delete": {
      return `${message.payload.userId}:${message.payload.itemId ?? "*"}`;
    }
    case "entry_media_delete": {
      return `${message.payload.userId}:${message.payload.entryId ?? "*"}`;
    }
    case "import_file_delete":
    case "import_file_expire": {
      return `${message.payload.userId}:${message.payload.key}`;
    }
    case "email":
    case "operator_email": {
      return message.payload.dedupeKey;
    }
    case "product_link": {
      return message.payload.userId;
    }
    case "manual_conditions_delete": {
      return `${message.payload.userId}:${message.payload.runId}`;
    }
  }
}

/**
 * A stored row read back: the message, or what is wrong with it. The two
 * failures are named apart because they point at different culprits — a
 * payload that is not JSON was written wrong, a well-formed one that fails
 * the union is a kind or shape this build does not know (law 9's rollback
 * case).
 */
export type ReadOutboxRow =
  | { readonly ok: true; readonly message: OutboxMessage }
  | { readonly ok: false; readonly problem: string };

/**
 * Never throws: a row that cannot be read is surfaced by the caller, not
 * allowed to take the drain down with it.
 */
export function readOutboxRow(kind: string, payload: string): ReadOutboxRow {
  let decoded: unknown;
  try {
    decoded = JSON.parse(payload);
  } catch {
    return { ok: false, problem: "payload is not JSON" };
  }
  const parsed = outboxMessageSchema.safeParse({ kind, payload: decoded });
  return parsed.success
    ? { ok: true, message: parsed.data }
    : { ok: false, problem: "not a kind and payload this build knows" };
}

/**
 * The kinds that carry an email, read from the union: a kind added with an
 * `email` in its payload is one of them, and is not owed until ops'
 * `BuiltEmailMessage` has a maker for it.
 */
export type EmailOutboxKind = Extract<
  OutboxMessage,
  { payload: { email: unknown } }
>["kind"];

export type PayloadOf<K extends OutboxKind> = OutboxMessageOf<K>["payload"];

/**
 * Declared here, not with the drain in `ops/outbox`, so a module that only
 * writes a handler (weather's manual conditions) never imports `ops`.
 */
/**
 * Every kind's handler: what a drain is handed. A mapped type, compared
 * by shape, so one handler can serve two kinds whose payloads it fits
 * (the email handler, for `email` and `operator_email`).
 */
export type OutboxHandlers = {
  readonly [K in OutboxKind]: {
    /**
     * Does the work; throws when it could not, and the row stays owed.
     * The handle is the primary's, since a handler reads and then batches
     * (design 277 §1b).
     * `rowId` is the row being worked, for a handler that must mark it
     * before the delete (an email, once sent). `OWED_AGAIN` (ops/outbox) says the work is
     * done in part and the rest is owed to the next drain (design 232): the
     * row stays, with its attempts back at none, since nothing failed.
     * A `Refused` (ops/outbox) says the far side will not take this row's work.
     */
    readonly run: (
      db: PrimaryCoreDb,
      payload: PayloadOf<K>,
      rowId: string,
    ) => Promise<unknown>;
    /**
    Sentry context for a failure (law 7): ids to act on, never secrets.
    */
    readonly context: (payload: PayloadOf<K>) => Record<string, string>;
  };
};

export type OutboxHandler<K extends OutboxKind> = OutboxHandlers[K];
