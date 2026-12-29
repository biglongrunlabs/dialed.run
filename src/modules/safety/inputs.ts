/**
 * The safety server functions' input contracts, apart from `functions.ts`
 * because no test can import that file (R-41).
 *
 * **Error copy lives in these messages**, not in the components: client and
 * server run the same schema, so this is the sentence the runner reads.
 *
 * **Each schema is built on every call**, never at module scope, here or in a
 * caller (design 363): built at load, every mutant in it is static, and
 * Stryker re-runs every related test for each.
 */
import { z } from "zod";

import { turnstileTokenSchema } from "../../lib/contracts/access";
import { isoDayOf } from "../../lib/contracts/age";
import { HOLD_CAUSES, REVIEW_SOURCES } from "../../lib/contracts/hold-causes";
import { HOLD_STATES } from "../../lib/contracts/hold-states";
import { EMAIL_MAX_LENGTH, usernameSchema } from "../../lib/contracts/garments";
import { takedownRequestSchema } from "../../lib/contracts/takedown";
import {
  MAX_PRODUCT_LINK_LENGTH,
  productLinkTooLong,
} from "../../lib/contracts/common";
import { isSiteName, typedSite } from "../../lib/domain";
import { rowIdSchema, ulidSchema } from "../../lib/ids";
import { nowSeconds } from "../../lib/now";
import { seenTimeSchema } from "../../lib/seen-revision";
import { LAST_SECOND, textUpTo } from "../../lib/sized";

import {
  closureRuleSchema,
  removalReasonSchema,
  declineReasonField,
  renameReasonSchema,
  entryReportReasonSchema,
  profileReportReasonSchema,
  reportSubjectTypeSchema,
} from "./rules/contracts";

/**
 * Free text on a report. Optional, because a required box would turn a
 * thirty-second action into a writing task most people abandon. Capped,
 * because a person reads it on the review page.
 */
function reportNoteSchema() {
  return z
    .string()
    .trim()
    .max(500, "Keep it under 500 characters — a line or two is plenty.")
    .optional();
}

function reportFields() {
  return {
    /**
     * Not a ULID: a report can name a profile, and user ids come from Better
     * Auth. Bounded instead.
     */
    subjectId: rowIdSchema,
    note: reportNoteSchema(),
    /**
     * W1's "Block them as well" checkbox. Part of the report rather than a
     * second call, because a reporter who ticked it and lost the second
     * request would be told the report worked while the block silently did
     * not.
     */
    alsoBlock: z.boolean().optional(),
  };
}

/**
 * A report, its reasons by what it names: a profile takes R55·214's
 * profile reasons, and anything else W1's. A profile reason on an entry
 * (or the reverse) is refused rather than stored, so the Desk never reads
 * a sentence that was not on the sheet the runner saw.
 */
export function fileReportInput() {
  return z.discriminatedUnion("subjectType", [
    z.object({
      subjectType: z.literal("profile"),
      reason: profileReportReasonSchema,
      ...reportFields(),
    }),
    z.object({
      subjectType: reportSubjectTypeSchema.exclude(["profile"]),
      reason: entryReportReasonSchema,
      ...reportFields(),
    }),
  ]);
}
export type FileReportValues = z.infer<ReturnType<typeof fileReportInput>>;

/**
 * R55·214's Block without reporting: the runner, and the key the sheet
 * minted when it opened (law 8b), which outlives the block, so a late
 * duplicate after an Unblock blocks nothing (#1405).
 */
export function blockRunnerInput() {
  return z.object({
    userId: rowIdSchema,
    idempotencyKey: ulidSchema,
  });
}

/**
 * W2's Unblock: the runner, and when the block was made as the roster
 * listed it, so a late duplicate after a second block is refused (#1405).
 */
export function unblockRunnerInput() {
  return z.object({
    userId: rowIdSchema,
    blockedAt: seenTimeSchema,
  });
}

/**
 * Releasing a burst of one cause's holds (design 164): which cause, and
 * from when, in epoch seconds.
 */
export function releaseHoldsInput() {
  return z.object({
    cause: z.enum(HOLD_CAUSES),
    since: z.number().int().nonnegative().lte(LAST_SECOND),
  });
}

/**
 * A review decision that can take content down: the reason is the statement
 * the author is sent, and `quarantine` is the suspected-CSAM Remove, which
 * keeps one copy out of every route's reach. `clear` takes a photo whose file
 * is missing off its kit or garment (D-157): no reason, because it is no
 * verdict on the runner.
 */
/**
 * A Review row as the page showed it: when it last went in front of a
 * person, and why, and when the page was read. A decision is held to the
 * first two, and one on a row re-opened since is answered as already
 * decided.
 */
export function shownRowSchema() {
  return z.object({
    openedAt: z.number().int().lte(LAST_SECOND).nullable(),
    source: z.enum(REVIEW_SOURCES),
    // When the server read the page, in whole seconds: an Approve counts
    // from it, and the server clamps it (`reviewResolution`).
    readAt: z.number().int().nonnegative().lte(LAST_SECOND),
  });
}

/**
The queue row a decision is about, and that row as the page showed it.
*/
function decidedRowFields() {
  return { queueId: ulidSchema, shown: shownRowSchema() };
}

export function reviewActionInput() {
  return z.discriminatedUnion("action", [
    z.object({
      ...decidedRowFields(),
      action: z.literal("approve"),
    }),
    z.object({
      ...decidedRowFields(),
      action: z.literal("clear"),
    }),
    z.object({
      ...decidedRowFields(),
      action: z.literal("remove"),
      reason: removalReasonSchema,
    }),
    z.object({
      ...decidedRowFields(),
      action: z.literal("quarantine"),
      reason: removalReasonSchema,
    }),
  ]);
}

export type ReviewActionValues = z.infer<ReturnType<typeof reviewActionInput>>;

/**
 * A garment photo found by copy search, taken down from Review (R-167,
 * design 159): the garment, and a garment row's own Remove or suspected-
 * CSAM Remove with its reason. No Approve — nothing queued it.
 */
export function garmentMatchActionInput() {
  return z.object({
    itemId: ulidSchema,
    action: z.enum(["remove", "quarantine"]),
    reason: removalReasonSchema,
    // The photo the Desk showed (#1406): a decision made on it takes down
    // nothing once the owner has replaced it.
    photoKey: z.string().min(1).max(256),
  });
}

export type GarmentMatchActionValues = z.infer<
  ReturnType<typeof garmentMatchActionInput>
>;

/**
 * A decision on a handle the re-ask flagged (D-97): Keep clears the flag, and
 * Rename is the moderator's force-rename, whose reason the runner is shown.
 * Never Remove.
 */
// fallow-ignore-next-line code-duplication -- a union of a handle's two decisions, beside the four a content row takes; the fields they share are decidedRowFields
export function handleReviewInput() {
  return z.discriminatedUnion("action", [
    z.object({
      ...decidedRowFields(),
      action: z.literal("keep"),
    }),
    z.object({
      ...decidedRowFields(),
      // The handle the row showed: a Rename takes away only that one.
      handle: usernameSchema(),
      action: z.literal("rename"),
      nameReason: renameReasonSchema,
    }),
  ]);
}

export type HandleReviewValues = z.infer<ReturnType<typeof handleReviewInput>>;

/**
 * A copyright hold the Desk acts on (D-130, D-146): "Court action filed" or
 * "Case over", each naming only the hold.
 */
export function copyrightHoldInput() {
  return z.object({ holdId: ulidSchema });
}

/**
 * The kit the Desk opens (#388), from its URL. An id that is not one reads
 * as no kit, which the page says in words, rather than an error page.
 */
export function deskKitInput() {
  return z.object({ entryId: rowIdSchema.catch("") });
}

/**
 * RECEIVED ON's two refusals (round 39 #73), in design's words. An empty
 * or unreadable day is asked for as a future one is: pick a day.
 */
export const RECEIVED_ON_COPY = {
  future: "Pick today or an earlier day.",
  beforeHidden: "Pick a date on or after it was hidden.",
} as const;

/**
 * "Counter-notice received" (round 39 #73): the hold, and the day the
 * counter-notice arrived, `YYYY-MM-DD` as a date field writes it — today
 * or earlier, by the Desk's clock, which is UTC.
 */
export function counterNoticeInput() {
  return z.object({
    holdId: ulidSchema,
    receivedOn: z.iso
      .date({ error: RECEIVED_ON_COPY.future })
      .refine((day) => day <= isoDayOf(nowSeconds()), RECEIVED_ON_COPY.future),
  });
}

/**
 * The form's schema for one hold: the day may not come before the hide.
 * The server holds the same line in its update, since it is not told when
 * the hold began.
 */
export function counterNoticeInputFor(hiddenAt: number) {
  return counterNoticeInput().refine(
    (values) => values.receivedOn >= isoDayOf(hiddenAt),
    { path: ["receivedOn"], error: RECEIVED_ON_COPY.beforeHidden },
  );
}

/**
 * A Desk field the operator must fill: trimmed, at least a character, at
 * most 500. The empty-field copy is the form's own.
 */
function requiredDeskNote(whenEmpty: string) {
  return z
    .string()
    .trim()
    .min(1, whenEmpty)
    .max(500, "Keep it under 500 characters.");
}

/**
 * A copyright takedown from the Desk (SAF-6): a named photo or entry, and
 * the notice it answers — kept on the audit row, "who, what and why".
 */
export function takedownInput() {
  return z.object({
    subjectType: z.enum(["entry", "photo"], {
      error: "Pick a photo or an entry.",
    }),
    subjectId: ulidSchema,
    notice: requiredDeskNote("Say who sent the notice and its reference."),
  });
}

/**
 * The takedown as its press sends it (law 8b): the form's fields and the
 * form's key, which names the action the press records. A repeat of the
 * press finds that record and takes nothing down again.
 */
export function takedownPress() {
  return takedownInput().extend({
    idempotencyKey: ulidSchema,
  });
}

export function forceRenameInput() {
  return z.object({
    userId: rowIdSchema,
    // The handle the page showed: a Rename takes away only that one. Left
    // out, the page showed the runner with none (#1406), and a runner who
    // has picked one since is renamed nothing.
    shown: usernameSchema().optional(),
    // Not `reason`: D8 draws Rename beside Close account, whose field is
    // `reason`, and a field's name is its id.
    nameReason: renameReasonSchema,
  });
}

/**
An account on D8, by id: what Reopen, Send deletion link and Keep account extend.
*/
function accountInput() {
  return z.object({
    userId: rowIdSchema,
  });
}

/**
A closed account on D8: the account, and the closure the page showed, by its time.
*/
function closedAccountInput() {
  return accountInput().extend({
    bannedAt: z.number().int().nonnegative().lte(LAST_SECOND),
  });
}

/**
 * Reopen account (#1346): the account, and the closure the page showed,
 * by its time. The lift is held to it, so a late duplicate after the
 * account was closed again lifts nothing.
 */
export function unbanUserInput() {
  return closedAccountInput();
}

/**
 * Send deletion link (#1406): the account, and the closure the page
 * showed. The link is held to it, so a late duplicate after a Reopen and
 * a new closure sends nothing.
 */
export function deletionLinkInput() {
  return closedAccountInput();
}

/**
 * Keep account on a flagged runner (D-161 1): the account by id, and the
 * time of the flag the page showed, which the Keep is held to.
 */
export function keepAccountInput() {
  return accountInput().extend({
    flaggedAt: seenTimeSchema,
  });
}

/**
The run whose removals its author's page shows (R-140). `runId` is bounded,
not a ULID: a malformed `/runs/abc` must reach the page's own not-found and
not fail here first. `since` is a kit page's own `createdAt`.
*/
export function runRemovalsInput() {
  return z.object({
    runId: rowIdSchema,
    since: z.number().int().nonnegative().lte(LAST_SECOND).optional(),
  });
}

/**
 * D8's search and filter (round 27 #22). Both optional: the page opens on
 * everyone.
 */
export function runnersFilterInput() {
  return z.object({
    query: z.string().trim().max(254).optional(),
    filter: z.enum(["all", "reported", "flagged", "closed"]).default("all"),
  });
}

export function banUserInput() {
  return z.object({
    userId: rowIdSchema,
    /**
     * Required, unlike a report's note: the closure notice quotes this back to
     * them, except for an under-18 or suspected-CSAM closure.
     */
    reason: requiredDeskNote(
      "Say why — the ban notice quotes this back to them.",
    ),
    /**
     * The rule it breaks, which the notice names (C8, D-145), or under 18 or
     * suspected CSAM, whose notices name none.
     */
    rule: closureRuleSchema,
    /**
     * When the page that showed the account open was loaded (#1286). The
     * close is held to it: nothing decided on the account since, so a late
     * duplicate after a Reopen closes nothing.
     */
    seenAt: seenTimeSchema,
  });
}

/**
 * The Desk's Deny domain (#1166). What was typed must name a site
 * (`typedSite`): an http link, a path or a lone TLD is refused, and a whole
 * https link is fine.
 *
 * It does not replace the value with the site: client and server both parse,
 * and `typedSite` is not idempotent (`www.www.example.com` loses one `www.`
 * each time), so `denyDomain` takes the site once, from what
 * was typed.
 */
export function denyDomainInput() {
  return z.object({
    domain: z
      .string()
      .trim()
      .min(1, "Enter a domain.")
      // A pasted link is held to the product link's own cap (SA-M17).
      .max(MAX_PRODUCT_LINK_LENGTH, productLinkTooLong())
      .refine(
        (value) => isSiteName(typedSite(value)),
        "That isn't a domain or an https link.",
      )
      .refine(
        (value) => typedSite(value).length <= 253,
        "That is longer than any real domain.",
      ),
    /**
     * Required (owner, 2026-11-29): an undeny reads it first, and it is the
     * only record of why the domain was denied.
     */
    reason: requiredDeskNote("Say why."),
  });
}

/**
 * Deny domain as the form sends it: the fields, and the key the form
 * minted (law 8b), which outlives the denial, so a late duplicate after an
 * Undeny denies nothing (#1405).
 */
export function denyDomainPress() {
  return denyDomainInput().extend({
    idempotencyKey: ulidSchema,
  });
}

/**
 * The Desk's Undeny (#1166): the row as the list showed it, its domain and
 * when it was added, so a retried Undeny cannot delete a newer denial of
 * the same domain that another operator made since.
 */
export function undenyDomainInput() {
  return z.object({
    domain: z.string().trim().min(1).max(253),
    createdAt: z.number().int().nonnegative().lte(LAST_SECOND),
  });
}

/**
 * `/takedown`'s request (design 136): the shared form schema, and the
 * Turnstile answer riding beside it, as Au5's request carries one.
 */
export function takedownRequestInput() {
  return takedownRequestSchema().extend({
    turnstileToken: turnstileTokenSchema(),
  });
}

/**
The removal request a decision or a block is on, by its id.
*/
function removalRequestRef() {
  return z.object({ requestId: ulidSchema });
}

/**
 * What the page showed of a request when the operator decided it: what
 * filing decided (none for a link that is not ours), and whether its
 * receipt's link was pressed. The decision is held to both, so a press
 * from before a confirm, a block or the valve acts on nothing.
 */
function removalShown() {
  return z.object({
    holdState: z.enum(HOLD_STATES).optional(),
    isConfirmed: z.boolean(),
  });
}

/**
 * Block and decline all (design 137): the request whose requester it is,
 * and what the page showed when it asked (`BlockShown`): whether the
 * request was confirmed, and its requester's open set. The count's cap
 * only bounds the parse; it is far past any set filing's limits can
 * build.
 */
export function blockRequesterInput() {
  return removalRequestRef().extend({
    shown: z.object({
      isConfirmed: z.boolean(),
      count: z.number().int().positive().max(1_000_000),
      newestAt: seenTimeSchema,
      readAt: seenTimeSchema,
    }),
  });
}

/**
 * Unblock (design 137): the blocked key, an address's or a network's, as
 * Review listed it. A network's is 64 hex characters, so the address's
 * cap bounds both.
 */
export function unblockRequesterInput() {
  return z.object({
    key: z.string().min(1).max(EMAIL_MAX_LENGTH),
    // When the block was made, as Review listed it (#1405): a late duplicate
    // after the key was blocked again lifts nothing.
    createdAt: seenTimeSchema,
  });
}

/**
 * More than a report number takes as it is pasted, with the spaces around
 * it: anything longer is not one.
 */
const REPORT_ID_TYPED_MAX = 200;

/**
 * Review's "Record the NCMEC report" (C12): which quarantine, and
 * CyberTipline's id for the report when the operator has it. The field
 * is optional, so an empty one means none; bounded and plain, because it
 * is copied from NCMEC's confirmation rather than written.
 */
export function ncmecReportInput() {
  const ask =
    "Paste the report number as NCMEC gave it: letters, digits and dashes, 40 at most.";
  return z.object({
    recordId: ulidSchema,
    reportId: textUpTo(REPORT_ID_TYPED_MAX, ask)
      .trim()
      .regex(/^[\w-]{0,40}$/u, ask)
      .optional()
      .transform((id) => (id === "" ? undefined : id)),
    // When Review showed the record reported, or `null` for not yet
    // (#1406): a late duplicate after a corrected number writes nothing.
    seenReportedAt: seenTimeSchema.nullable(),
    // The number shown with it (#1406): a correction keeps the first time.
    seenReportId: z.string().max(40).nullable(),
  });
}

/**
A confirm link's token, in characters: 32 bytes, two hex digits each.
*/
const CONFIRM_TOKEN_LENGTH = 64;

/**
 * A confirm link's token (design 137): 32 random bytes, hex. Anything
 * else is a link nobody sent.
 */
function confirmTokenSchema() {
  // No anchors: the text is at most 64 characters, so 64 hex digits are
  // all of it, and an anchor would change nothing.
  return textUpTo(CONFIRM_TOKEN_LENGTH).regex(/[\da-f]{64}/u);
}

export function takedownConfirmInput() {
  return z.object({ token: confirmTokenSchema() });
}

/**
 * `/takedown/confirm?token=`: the token when it is one, and nothing
 * otherwise; and whether the receipt sent it as a link that proves an
 * address (`for=address`), which chooses only the page's words.
 */
export function takedownConfirmSearch(
  search: Readonly<Record<string, unknown>>,
): { token?: string | undefined; isForAddress: boolean } {
  const parsed = confirmTokenSchema().safeParse(search.token);
  return {
    token: parsed.success ? parsed.data : undefined,
    isForAddress: search.for === "address",
  };
}

/**
The longest `after`: one digit, sixteen and an id's 26, with two dots.
*/
const AFTER_MAX = 45;

/**
 * Review's search: `after`, the page its removal requests start after, as
 * the last request of the page before (`<waits>.<due_at>.<id>`, the list's
 * own `next`). Anything else is dropped, and the list starts at the top.
 */
export function removalRequestsSearch() {
  return z.object({
    after: textUpTo(AFTER_MAX)
      .regex(/^[01]\.\d{1,16}\.[0-9A-HJKMNP-TV-Z]{26}$/u)
      .optional()
      .catch(undefined),
  });
}

export function removalDecisionInput() {
  return z.discriminatedUnion("outcome", [
    removalRequestRef().extend({
      outcome: z.literal("removed"),
      shown: removalShown(),
      // The takedown's id (law 8b): one per Take it down, so a repeat
      // of the press knows the takedown it recorded.
      idempotencyKey: ulidSchema,
    }),
    removalRequestRef().extend({
      outcome: z.literal("declined"),
      reason: declineReasonField(),
      shown: removalShown(),
    }),
  ]);
}

/**
 * Opening a review row's WHO REPORTED fold (D-164): the row it is on.
 */
export function reportersInput() {
  return z.object({ queueId: ulidSchema });
}
