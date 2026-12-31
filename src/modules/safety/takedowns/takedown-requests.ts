/**
 * Requests to remove an intimate image shared without consent, from
 * someone who may have no account (D-117): the TAKE IT DOWN Act's
 * signed-out path, beside the in-app `intimate` report.
 *
 * A request whose link is ours hides it at once, unless an abuse limit
 * (`./takedown-limits`) stops it. A person decides within the 48 hours
 * its `dueAt` keeps. The decision is `feed`'s (`decideRemovalRequest`),
 * because taking something down is; a Decline gives the subject back
 * through `releaseHoldWrites`.
 */
import type { PrimaryCoreDb } from "../../../env";
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { drizzle, DrizzleD1Database } from "drizzle-orm/d1";
import {
  alias,
  type SQLiteColumn,
  type SQLiteTable,
} from "drizzle-orm/sqlite-core";

import {
  entryPhotos,
  moderationActions,
  outfitEntries,
  reviewQueue,
  takedownBlocks,
  takedownRequests,
  userProfiles,
} from "../../../db/schema-core";
import {
  blockedReason,
  removalRequestNotice,
  takedownSubjectNamed,
} from "../../../lib/contracts/takedown";
import type {
  TakedownRequestValues,
  TakedownSubject,
} from "../../../lib/contracts/takedown";
import type { PurgeTags } from "../../../lib/cache-tags";
import type { HoldState } from "../../../lib/contracts/hold-states";
import { readInChunks } from "../../../lib/chunked";
import { newUlid } from "../../../lib/ids";
import { isCheckableToken } from "../../../lib/turnstile-token";
import { nowSeconds } from "../../../lib/now";
import { changedSinceLoaded } from "../../../lib/seen-revision";
import { columnWhere, firstRowWhere } from "../../../lib/sql/keyed-read";
import { qualified } from "../../../lib/sql/qualified";
import {
  operatorEmailMessage,
  type EmailReceipt,
  type OwableMessage,
} from "../../ops/outbox";
import { emailDebt } from "../../email";
import {
  claimLimit,
  countInBatchWhere,
  countSend,
  sendClaimOf,
  Uncounted,
  type LimitsPosture,
  type ReceiptFor,
  inboxKey,
} from "../../ops/limits";
import { adminUserIds } from "../rules";
import { REMOVAL_DUE_SECONDS, removalDueLabel } from "../rules";
import { subjectCacheTagsOf } from "../rules";
import { subjectAuthorNotice, givenBackNotice } from "../notices";
import { otherPhotosOf, type OtherPhotos } from "../review";
import { photoMatchesOf, type PhotoMatches } from "../review";
import {
  filedSubjectOf,
  namedIds,
  requestSubjectOf,
  requestSubjectsOf,
  subjectPhotoKeysOf,
} from "./request-subject";
import { ipKey } from "./requester-key";
import { counted } from "../limits";
import { openedUnderBar, requestHolds } from "../review";
import {
  alertRoomSql,
  blockedSql,
  confirmTokenHash,
  filedInHourBesidesSql,
  holdStateSql,
  newConfirmToken,
  TAKEDOWN_ALERTS_PER_HOUR,
  TAKEDOWN_VALVE_PER_HOUR,
  valveHour,
  valveShutSql,
} from "./takedown-limits";

type Db = ReturnType<typeof drizzle<Record<string, never>>>;

/**
 * An email owed once for each row of `from.table` that `from.where`
 * matches as the statement runs: `ops`' `oweInCoreWhere`, handed in
 * since `ops` imports this module. Every condition here is one request's
 * own row, so a debt is owed once or not at all.
 */
export type OweEmailWhere = (
  message: OwableMessage,
  from: { readonly table: SQLiteTable; readonly where: SQL },
) => BatchItem<"sqlite">;

/**
 * The key the edge purges of removal requests are counted under
 * (`purgePublicPagesFor`), site-wide: a requester may have no account, so
 * there is no runner to count them against. Past its share a held page
 * waits out its 60-second lifetime, which is the guarantee.
 */
export const REMOVAL_REQUESTS_PURGE_KEY = "removal-requests";

export type TakedownRequestResult =
  | { readonly status: "received" }
  | { readonly status: "limited"; readonly until: number }
  | { readonly status: "refused" };

/**
 * What a request needs beyond its form: the Turnstile answer, checked by
 * `verify` (`ops`', handed in, since `ops` imports this module), the
 * address the visitor's limit counts, and whether this deployment limits.
 */
export interface TakedownRequestInput<
  Attempt extends CheckableAttempt,
> extends TakedownRequestValues {
  readonly attempt: Attempt;
  readonly remoteIp: string | undefined;
  readonly posture: LimitsPosture;
}

export interface TakedownRequestDeps<Attempt extends CheckableAttempt> {
  readonly verify: (attempt: Attempt) => Promise<{ readonly ok: boolean }>;
  readonly oweWhere: OweEmailWhere;
  /**
  `TAKEDOWN_SECRET`, which keys the visitor's IP (design 137); absent, the
  limits match requesters by email alone.
  */
  readonly secret?: string | undefined;
  /**
  `ops`' edge purge, handed in for the reason `verify` is (design 163).
  */
  readonly purge: PurgeTags;
}

interface CheckableAttempt {
  readonly token: string | undefined;
}

/**
 * File a request. The order is the design: a token Turnstile could never
 * accept is refused before anything is spent; the visitor's count comes
 * before Turnstile, so a visitor past it costs no check; the requester's
 * count comes after, so a visitor who cannot pass Turnstile cannot spend a
 * requester's receipts. The row, the alerts and the receipt are one batch,
 * so a request is never recorded without the emails that make its 48 hours
 * someone's job (law 8c).
 *
 * **A repeat is the first request** (law 8b): the form's key, scoped to
 * the address, finds it, and nothing is written or sent again.
 *
 * **The row decides what the request does** (`decisionWrites`): the limits
 * are read as its insert runs, and every other statement is conditional on
 * the row as written, so requests sent together are counted one after
 * another.
 */
export async function fileTakedownRequest<Attempt extends CheckableAttempt>(
  db: PrimaryCoreDb,
  input: TakedownRequestInput<Attempt>,
  deps: TakedownRequestDeps<Attempt>,
  now = nowSeconds(),
): Promise<TakedownRequestResult> {
  const email = input.email.toLowerCase();
  const earlier = await firstRowWhere(
    db,
    takedownRequests,
    and(
      eq(takedownRequests.requesterEmail, email),
      eq(takedownRequests.idempotencyKey, input.idempotencyKey),
    ),
  );
  if (earlier !== undefined) return { status: "received" };
  if (!isCheckableToken(input.attempt.token)) return { status: "refused" };
  const visitorUntil = await visitorCount(db, input, now);
  if (visitorUntil !== undefined) {
    return { status: "limited", until: visitorUntil };
  }
  const verdict = await deps.verify(input.attempt);
  if (!verdict.ok) return { status: "refused" };
  const keys = {
    requesterKey: inboxKey(email),
    ipKey: await ipKey(input.remoteIp, deps.secret),
  };
  const counted = await requestCount(db, input.posture, keys.requesterKey, now);
  if (typeof counted === "number") return { status: "limited", until: counted };
  const id = newUlid();
  const dueAt = now + REMOVAL_DUE_SECONDS;
  const subject = await filedSubjectOf(db, input.location);
  const row = rowOf(id);
  const acts = await rowActs(db, row, subject, now);
  const count = await requestsThisHour(db, now, id);
  await db.batch([
    // batch-unguarded -- every statement after it is held to this row's id
    // (`rowOf`), so a repeat whose key refused the row lands none of them
    db
      .insert(takedownRequests)
      .values({
        id,
        requesterEmail: email,
        signature: input.signature,
        location: input.location,
        subjectType: subject?.subjectType,
        subjectId: subject?.subjectId,
        description: input.description === "" ? undefined : input.description,
        dueAt,
        createdAt: now,
        idempotencyKey: input.idempotencyKey,
        requesterKey: keys.requesterKey,
        ipKey: keys.ipKey,
        holdState: sql`${holdStateSql(keys, now, subject)}`,
        posterUsername: input.posterUsername,
      })
      .onConflictDoNothing(),
    ...acts,
    ...operatorAlerts(
      deps.oweWhere,
      counted,
      { id, dueAt, subject },
      row.alerts(now),
    ),
    ...valveAlerts(db, deps.oweWhere, { now, count }, row.owesSummary(now)),
    ...receipts(
      deps.oweWhere,
      counted,
      { id, email, dueAt, subject },
      { row, now },
    ),
  ]);
  await purgeIfHeld(db, { id, subject }, now, deps.purge);
  return { status: "received" };
}

/**
 * What a request does, written on its own row (`row`) right after the
 * insert or the confirm's claim has recorded the limits' state, in the
 * same batch. In order, since each statement counts what the ones before
 * it wrote:
 *
 * - the valve quieted it but its subject is already out of public view:
 *   `held`, since it hides nothing new;
 * - it may act on a subject a hold moves, or one already out of view:
 *   `held_at`, and `hid_at` too where the subject is still public, so this
 *   request is the one that hides it (the hold itself runs after these);
 * - it may act but newly hid nothing, and the hour's one-by-one alerts
 *   have room: `alerted_at`;
 * - it held nothing and there was no room: `valve`. One that holds its
 *   subject stays `held`; both owe the valve's hourly alert
 *   (`row.owesSummary`);
 * - it may still act but its link is not ours: no state;
 * - its requester is blocked: `declined` with the block's reason and no
 *   operator, so it is recorded and waits for nobody.
 */
function decisionWrites(
  db: Db,
  row: SQL,
  subject: TakedownSubject | undefined,
  now: number,
): BatchItem<"sqlite">[] {
  const mayAct = and(row, eq(takedownRequests.holdState, "held"));
  const heldNothing = and(mayAct, isNull(takedownRequests.heldAt));
  return [
    ...(subject === undefined
      ? []
      : [
          // batch-unguarded -- one case of those above, one statement each:
          // only a request the valve quieted whose subject is already out of
          // view is held here, and the statements after it read what this one
          // wrote
          db
            .update(takedownRequests)
            .set({ holdState: "held" })
            .where(
              and(
                row,
                eq(takedownRequests.holdState, "valve"),
                subjectOutOfView(subject),
              ),
            ),
          // batch-unguarded -- only a request that may act on a subject it can
          // hold records the hold; one that held nothing is the valve's
          // statement below
          db
            .update(takedownRequests)
            .set({ heldAt: now })
            .where(and(mayAct, subjectHoldable(subject))),
          // batch-unguarded -- only a request that may act on a subject still
          // public records a hide; one already out of view hid nothing
          db
            .update(takedownRequests)
            .set({ hidAt: now })
            .where(and(mayAct, subjectPublic(subject))),
        ]),
    // batch-unguarded -- only a request that hid nothing, while the one-by-one
    // alerts have room, is marked alerted; the rest are the hourly summary's
    db
      .update(takedownRequests)
      .set({ alertedAt: now })
      .where(and(mayAct, isNull(takedownRequests.hidAt), alertRoomSql(now))),
    // batch-unguarded -- only a request that held nothing and was not alerted
    // goes to the valve; every other was settled by a statement above
    db
      .update(takedownRequests)
      .set({ holdState: "valve" })
      .where(and(heldNothing, isNull(takedownRequests.alertedAt))),
    ...(subject === undefined
      ? [
          // batch-unguarded -- only a link that is not ours, which holds
          // nothing, loses its state here
          db
            .update(takedownRequests)
            .set({ holdState: sql`null` })
            .where(mayAct),
        ]
      : []),
    // batch-unguarded -- only a blocked requester's request is declined here;
    // any other is not in that state
    db
      .update(takedownRequests)
      .set({
        status: "declined",
        declineReason: blockedReason(),
        resolvedAt: now,
      })
      .where(and(row, eq(takedownRequests.holdState, "blocked"))),
  ];
}

/**
 * What the request's row, once written, does in the same batch: its
 * decisions, then the hold where it held its subject, then the author's
 * notice where it newly hid it. Async because the notice's recipient is
 * read before the batch.
 */
async function rowActs(
  db: Db,
  row: ReturnType<typeof rowOf>,
  subject: TakedownSubject | undefined,
  now: number,
): Promise<BatchItem<"sqlite">[]> {
  const hid = holds(row.newlyHid(now));
  const held = holds(row.hid(now));
  const told = subject === undefined ? [] : await holdNotice(db, subject, hid);
  return [
    ...decisionWrites(db, row.written, subject, now),
    ...holdWrites(db, subject, held),
    ...told,
  ];
}

/**
 * Predicates on the one request a batch wrote, so later statements act on
 * the row as written. `also` narrows each to the confirm's own moment;
 * filing needs none, since its row is new.
 */
function rowOf(id: string, also: SQL = sql`1`) {
  const row = (condition: SQL) =>
    sql`(${takedownRequests.id} = ${id} and ${also} and ${condition})`;
  return {
    /**
    The batch wrote it: an insert a repeat's key refused wrote nothing.
    */
    written: row(sql`1`),
    /**
    It held its subject at `now`, already out of public view or not.
    */
    hid: (now: number) => row(sql`${takedownRequests.heldAt} = ${now}`),
    /**
    It is the request that took its subject out of public view at `now`.
    */
    newlyHid: (now: number) => row(sql`${takedownRequests.hidAt} = ${now}`),
    /**
    It held nothing at `now` (`is not`, so an unset `held_at` answers true).
    */
    hidNothing: (now: number) =>
      row(sql`${takedownRequests.heldAt} is not ${now}`),
    /**
    It alerts every operator one by one: it newly hid its subject, or the hour's allowance had room.
    */
    alerts: (now: number) =>
      row(
        sql`(${takedownRequests.hidAt} = ${now} or ${takedownRequests.alertedAt} = ${now})`,
      ),
    /**
     * It owes the valve's hourly alert instead: quieted by the valve, or
     * holding a subject already out of view past the hour's allowance.
     */
    owesSummary: (now: number) =>
      row(
        sql`(${takedownRequests.holdState} = 'valve' or (${takedownRequests.heldAt} = ${now} and ${takedownRequests.hidAt} is null and ${takedownRequests.alertedAt} is null))`,
      ),
    /**
    Its recorded state is `state`; `isNot` answers true of an unset one.
    */
    is: (state: HoldState) =>
      row(sql`${takedownRequests.holdState} = ${state}`),
    isNot: (state: HoldState) =>
      row(sql`${takedownRequests.holdState} is not ${state}`),
  };
}

/**
A row condition as one for any statement: true while that row exists so.
*/
function holds(condition: SQL): SQL {
  return sql`exists (select 1 from ${takedownRequests} where ${condition})`;
}

function owedWhere(
  oweWhere: OweEmailWhere,
  message: OwableMessage,
  condition: SQL,
): BatchItem<"sqlite"> {
  return oweWhere(message, { table: takedownRequests, where: condition });
}

/**
 * Whether the request's subject is one it pins: one a hold moves, one
 * already hidden for review, or one removed (`HOLD_OR_REVIEW`), so a
 * request about a kit already in review still pins it there
 * (`review.ts`'s `notHeldByRequest`). False for a subject that does not
 * exist.
 */
function subjectHoldable(subject: TakedownSubject): SQL {
  const { table, where } = holdable(subject, HOLD_OR_REVIEW);
  return sql`exists (select 1 from ${table} where ${where})`;
}

/**
Whether the subject is one a request still pins, but no longer public.
*/
function subjectOutOfView(subject: TakedownSubject): SQL {
  return sql`(${subjectHoldable(subject)} and not ${subjectPublic(subject)})`;
}

/**
 * Whether a hold would newly hide the subject: it is in a state a hold
 * moves from (a photo not yet screened included), and a photo only while
 * its kit is public. A photo still passed on a kit out of view is out of
 * view, so a request holds it without hiding anything new (`holdWrites`
 * then hides the photo's own row).
 */
function subjectPublic(subject: TakedownSubject): SQL {
  const { table, where } = holdable(subject);
  return sql`exists (select 1 from ${table} where ${where}${onKitInView(subject)})`;
}

/**
 * For a photo's own row, that its kit is public; nothing more to ask of a
 * kit.
 */
function onKitInView(subject: TakedownSubject): SQL {
  return subject.subjectType === "photo"
    ? sql` and exists (select 1 from ${outfitEntries} where ${qualified(outfitEntries, outfitEntries.id)} = ${qualified(entryPhotos, entryPhotos.entryId)} and ${qualified(outfitEntries, outfitEntries.moderationStatus)} = ${HOLD_FROM_STATUS.entry})`
    : sql``;
}

/**
 * The edge purge, for a request whose row says it newly hid its subject
 * at `now` (`hid_at`): read back once the batch has landed, since only
 * the row knows (design 163).
 */
async function purgeIfHeld(
  db: Db,
  request: {
    readonly id: string;
    readonly subject: TakedownSubject | undefined;
  },
  now: number,
  purge: PurgeTags,
): Promise<void> {
  if (request.subject === undefined) return;
  const written = await firstRowWhere(
    db,
    takedownRequests,
    eq(takedownRequests.id, request.id),
  );
  if (written?.hidAt === now) await purgeHeld(db, request.subject, purge);
}

/**
 * The requester's receipt, in the words the row as written earns: hidden
 * where it held its subject, waiting where it waits on its confirm, and
 * otherwise received. Exactly one of the three conditions holds. They share
 * one dedupe key, and a second debt on a key keeps the first one's words, so
 * the plain receipt comes first: were two ever to hold, it is the one sent.
 */
function receipts(
  oweWhere: OweEmailWhere,
  counted: EmailReceipt<"removal_request_received">,
  request: {
    readonly id: string;
    readonly email: string;
    readonly dueAt: number;
    readonly subject: TakedownSubject | undefined;
  },
  at: Readonly<{ row: ReturnType<typeof rowOf>; now: number }>,
): BatchItem<"sqlite">[] {
  const { row, now } = at;
  const receipt = (
    words: { readonly isHidden: boolean; readonly waits: boolean },
    condition: SQL,
  ) =>
    owedWhere(
      oweWhere,
      emailDebt(
        counted,
        {
          to: { address: request.email },
          template: {
            kind: "removal_request_received",
            dueAt: request.dueAt,
            isHidden: words.isHidden,
            // The request, not a token, so no live token rests in the outbox
            // (`mintReceiptConfirmToken`).
            confirmRequestId: request.id,
            waits: words.waits,
            about: aboutOf(request.subject),
          },
        },
        { dedupeKey: `removal_request_received:${request.id}` },
      ),
      condition,
    );
  return [
    receipt(
      { isHidden: false, waits: false },
      sql`${row.hidNothing(now)} and ${row.isNot("confirm")}`,
    ),
    receipt({ isHidden: true, waits: false }, row.hid(now)),
    receipt({ isHidden: false, waits: true }, row.is("confirm")),
  ];
}

/**
 * What a receipt names its request as about: a kit of ours or a photo on
 * one, by the kit's id, or something that is not ours. Never the link as
 * typed.
 */
function aboutOf(subject: TakedownSubject | undefined) {
  if (subject === undefined) return { kind: "elsewhere" as const };
  return {
    kind:
      subject.subjectType === "entry" ? ("kit" as const) : ("photo" as const),
    entryId: subject.entryId,
  };
}

/**
 * The confirm token a receipt's link carries, minted when the receipt is
 * sent, so the outbox row never holds a live one. A blocked requester gets
 * one too, so their receipt looks like any other's. `undefined` once
 * confirmed or decided: the receipt then has no link. A second send mints
 * again, and only the last token works.
 */
export async function mintReceiptConfirmToken(
  // Any dialed-core handle: the outbox's drain asks with its own.
  db: DrizzleD1Database<Record<string, unknown>>,
  requestId: string,
): Promise<string | undefined> {
  const { token, hash } = await newConfirmToken();
  const open = or(
    eq(takedownRequests.status, "pending"),
    eq(takedownRequests.holdState, "blocked"),
  );
  const minted = await db
    .update(takedownRequests)
    .set({ confirmTokenHash: hash })
    .where(
      and(
        eq(takedownRequests.id, requestId),
        open,
        isNull(takedownRequests.confirmedAt),
      ),
    )
    .returning({ id: takedownRequests.id });
  return minted.length === 0 ? undefined : token;
}

/**
 * A kit a request hid leaves the edge now, not within the TTL. So does a
 * held photo's kit, whose page shows it, and the purge deletes the photo's
 * public copy (D-153).
 */
async function purgeHeld(
  db: Db,
  subject: TakedownSubject,
  purge: PurgeTags,
): Promise<void> {
  purge(await subjectCacheTagsOf(db, subject.subjectType, subject.subjectId));
}

/**
 * When the visitor's hourly tries return, if they have run out; nothing
 * when this deployment does not limit or the visitor may try.
 */
async function visitorCount(
  db: Db,
  input: {
    readonly posture: LimitsPosture;
    readonly remoteIp: string | undefined;
  },
  now: number,
): Promise<number | undefined> {
  if (!input.posture.isLimited) return undefined;
  const counted = await countSend(
    db,
    "takedown",
    input.remoteIp ?? "unknown",
    now,
  );
  const claim = sendClaimOf(counted);
  return claim.isAllowed ? undefined : claim.until;
}

/**
 * When the requester's receipts return, if they have run out; else the
 * receipt the request's emails are built with. Counted by `inboxKey`,
 * so every address that reaches one inbox shares one allowance. A limit
 * counts attempts: a filing whose batch then fails has spent its count.
 */
async function requestCount(
  db: Db,
  posture: LimitsPosture,
  requester: string,
  now: number,
): Promise<number | ReceiptFor<"takedown-to" | "limits off">> {
  if (!posture.isLimited) return new Uncounted("limits off", posture);
  const receipt = await claimLimit(db, "takedown-to", requester, now);
  return receipt.isAllowed ? receipt.receipt : receipt.until;
}

/**
 * One "Removal request, due by …" per operator, where the request alerts
 * one by one (`onlyIf`): at filing, or at its confirm (design 137).
 */
function operatorAlerts(
  oweWhere: OweEmailWhere,
  counted: EmailReceipt<"removal_requested">,
  request: {
    readonly id: string;
    readonly dueAt: number;
    readonly subject: TakedownSubject | undefined;
  },
  onlyIf: SQL,
): BatchItem<"sqlite">[] {
  // An operator's mail, drained ahead of every other email (design 232).
  return adminUserIds().map((userId) =>
    owedWhere(
      oweWhere,
      operatorEmailMessage(
        counted,
        {
          to: { userId },
          template: {
            kind: "removal_requested",
            dueAt: request.dueAt,
            isOurs: request.subject !== undefined,
          },
        },
        `removal_requested:${request.id}:${userId}`,
        // Checked again at the send (#1836): decided since, it goes unsent.
        { removal: { kind: "request", id: request.id } },
      ),
      onlyIf,
    ),
  );
}

/**
 * The busy-hour email's count (R62·349): `filedInHourBesidesSql`'s
 * requests, and the one that may owe the email. Read just before its
 * batch, since the email's payload is a value, so requests filed in the
 * same moment may each miss the others: the email is a heads-up.
 */
async function requestsThisHour(db: PrimaryCoreDb, now: number, id: string) {
  const others = await db
    .select({ n: sql<number>`count(*)` })
    .from(takedownRequests)
    .where(filedInHourBesidesSql(now, id));
  return counted(others) + 1;
}

/**
 * The valve's one alert per operator in an hour, where the request was
 * quieted (`onlyIf`). The count's hour runs from the first alert, so later
 * ones wait for the Desk even once the first has been sent; the dedupe key
 * is the clock hour, so two at once still owe one row. `hourOf.count` is
 * the hour's requests (`requestsThisHour`).
 */
function valveAlerts(
  db: Db,
  oweWhere: OweEmailWhere,
  hourOf: { readonly now: number; readonly count: number },
  onlyIf: SQL,
): BatchItem<"sqlite">[] {
  const hour = String(valveHour(hourOf.now));
  return adminUserIds().flatMap((userId) => {
    const alerts = countInBatchWhere(
      db,
      "takedown-valve",
      userId,
      holds(onlyIf),
      hourOf.now,
    );
    const alert = owedWhere(
      oweWhere,
      operatorEmailMessage(
        alerts.receipt,
        {
          to: { userId },
          template: {
            kind: "takedown_valve",
            // Still written for a build that reads only it (law 9).
            perHour: TAKEDOWN_VALVE_PER_HOUR,
            count: hourOf.count,
            hideLimit: TAKEDOWN_VALVE_PER_HOUR,
            emailLimit: TAKEDOWN_ALERTS_PER_HOUR,
          },
        },
        `takedown_valve:${hour}:${userId}`,
      ),
      sql`${onlyIf} and ${alerts.allowed}`,
    );
    return [alerts.count, alert];
  });
}

/**
 * Hide what a request's link names, in the request's own batch and only
 * where its row says it held (`onlyIf`). Only from the states `HOLD_FROM`
 * lists, never over a removal or a photo the classifier flagged, so a
 * request can never bring a subject back. A photo still passed on a kit out
 * of view is hidden too, so it stays hidden if the kit comes back.
 */
function holdWrites(
  db: Db,
  subject: TakedownSubject | undefined,
  onlyIf: SQL,
): BatchItem<"sqlite">[] {
  return subject === undefined
    ? []
    : [
        visibilityWrites[subject.subjectType](db, subject, {
          hold: true,
          when: onlyIf,
        }),
      ];
}

/**
 * The author's notice that a request hid their kit or photo: the one a
 * report's hide sends (D-145). `onlyIf` is the newly hid condition, so a
 * subject already hidden or removed is not announced again. A quarantine
 * that may follow tells nobody anything more (D-70).
 */
function holdNotice(
  db: Db,
  subject: TakedownSubject,
  onlyIf: SQL,
): Promise<BatchItem<"sqlite">[]> {
  return subjectAuthorNotice(
    db,
    "hidden",
    subject.subjectType,
    subject.subjectId,
    onlyIf,
  );
}

/**
 * A subject in one of `states`, and the row it names: by default those a
 * hold moves from (as `visibilityWrites` reads them, so the notice and the
 * hide cannot disagree about what "public" is), or `HOLD_OR_REVIEW`, which
 * adds a subject already hidden or removed, or `HELD`, which a
 * give-back moves from.
 */
function holdable(
  subject: TakedownSubject,
  states: Readonly<Record<TakedownSubject["subjectType"], SQL>> = HOLD_FROM,
) {
  const { table, id } = SUBJECT_ROWS[subject.subjectType];
  return {
    table,
    where: and(eq(id, subject.subjectId), states[subject.subjectType]),
  };
}

/**
 * The operator's decision on a request (`feed`'s `decideRemovalRequest`)
 * as the request records it, written only where `claimable` still holds
 * as the batch runs: the claim the decision's email and give-back follow.
 */
export function requestDecidedWrite(
  db: Db,
  decision: Readonly<{
    outcome: "removed" | "declined";
    reason?: string | undefined;
    now: number;
    actorId: string;
  }>,
  claimable: SQL | undefined,
) {
  return db
    .update(takedownRequests)
    .set({
      status: decision.outcome,
      // None for a removal, over a lapse's that its claim takes
      // (`lapsedBySweep`).
      declineReason: decision.reason ?? sql`null`,
      resolvedAt: decision.now,
      resolvedBy: decision.actorId,
    })
    .where(claimable);
}

/**
 * The takedown's hold on the request (`moderateContent`'s `heldTo`): it
 * fails the takedown's batch when the request is no longer pending, or no
 * longer as the page showed it (`asShown`), as it lands, setting its
 * status, which may not be empty, to nothing. `refused` reads that
 * failure.
 */
export function stillPendingHold(db: Db, requestId: string, asShown: SQL) {
  const status = sql<"pending">`(case when ${takedownRequests.status} = 'pending' and ${asShown} then ${takedownRequests.status} else null end)`;
  return {
    statement: db
      .update(takedownRequests)
      .set({ status })
      .where(eq(takedownRequests.id, requestId)),
    refused: (error: unknown) => {
      const text = String(error);
      return (
        text.includes("NOT NULL") && text.includes("takedown_requests.status")
      );
    },
  };
}

const SUBJECT_ROWS = {
  entry: { table: outfitEntries, id: outfitEntries.id },
  photo: { table: entryPhotos, id: entryPhotos.id },
} as const;

/**
 * A Decline's give-back, for the decision's batch: a kit the request held
 * goes back to `ok`, and a photo to `pending`, never `pass`, so it is
 * screened again before anyone else sees it. Only when
 *
 * - this request is the one just declined (`declinedAt` is the
 *   decision's moment, so a batch whose claim did not land restores
 *   nothing);
 * - no review row that may have hidden it is still open on the subject
 *   (that is a person's call still to make). One a report under the bar
 *   opened hid nothing, so it goes on waiting and holds nothing; and
 * - no other request for it still holds it (`requestHolds`).
 *
 * The author, told when it was hidden that they would hear the decision,
 * is told it was left up (owner's words, D-145). That notice goes first,
 * and only where the subject is still hidden, so it lands exactly when
 * the give-back after it moves the subject. A batch that declines many
 * puts every notice before the first give-back, so each is decided by what
 * was in view before any of them. A photo whose kit is out of view was
 * not left up, so nobody is told so; the kit's own decision tells them.
 */
export function releaseHoldWrites(
  db: Db,
  request: { readonly id: string; readonly declinedAt: number },
  subject: TakedownSubject,
): readonly [notice: BatchItem<"sqlite">, giveBack: BatchItem<"sqlite">] {
  const thisDeclined = and(
    eq(takedownRequests.id, request.id),
    eq(takedownRequests.status, "declined"),
    eq(takedownRequests.resolvedAt, request.declinedAt),
  );
  const reviewOpen = and(
    eq(reviewQueue.subjectType, subject.subjectType),
    eq(reviewQueue.subjectId, subject.subjectId),
    inArray(reviewQueue.status, ["pending", "reviewing"]),
    sql`not ${openedUnderBar()}`,
  );
  const otherHolds = requestHolds(
    sql`${and(
      eq(takedownRequests.subjectType, subject.subjectType),
      eq(takedownRequests.subjectId, subject.subjectId),
      ne(takedownRequests.id, request.id),
    )}`,
  );
  const when = and(
    exists(rowsWhere(db, takedownRequests, thisDeclined)),
    notExists(rowsWhere(db, reviewQueue, reviewOpen)),
    sql`not ${otherHolds}`,
  );
  const held = holdable(subject, HELD);
  return [
    givenBackNotice(
      db,
      subject,
      sql`${when} and exists (select 1 from ${held.table} where ${held.where}${onKitInView(subject)})`,
    ),
    visibilityWrites[subject.subjectType](db, subject, {
      hold: false,
      when,
    }),
  ];
}

function rowsWhere(
  db: Db,
  table: typeof takedownRequests | typeof reviewQueue,
  where: SQL | undefined,
) {
  return db
    .select({ one: sql`1` })
    .from(table)
    .where(where);
}

/**
 * The states a hold may start from: a public kit, and a photo that is
 * public or still to be screened. Never a removal, and never a photo the
 * classifier flagged.
 */
const HOLD_FROM_STATUS = { entry: "ok" } as const;

const HOLD_FROM = {
  entry: eq(outfitEntries.moderationStatus, HOLD_FROM_STATUS.entry),
  photo: inArray(entryPhotos.screenStatus, ["pending", "pass"]),
} as const;

/**
The state a hold leaves, and the one a give-back moves from.
*/
const HELD = {
  entry: eq(outfitEntries.moderationStatus, "hidden_pending_review"),
  photo: eq(entryPhotos.screenStatus, "hidden_pending_review"),
} as const;

/**
 * The states a request still pins: those a hold moves from, the one a
 * report's hide or a request's hold leaves (not public, a person will
 * look), and `removed`, where a copyright hold keeps it until a
 * counter-notice may give it back.
 */
const HOLD_OR_REVIEW = {
  entry: inArray(outfitEntries.moderationStatus, [
    "ok",
    "hidden_pending_review",
    "removed",
  ]),
  photo: inArray(entryPhotos.screenStatus, [
    "pending",
    "pass",
    "hidden_pending_review",
    "removed",
  ]),
} as const;

/**
A hold or a give-back, and the condition it waits on.
*/
interface VisibilityChange {
  readonly hold: boolean;
  readonly when: SQL | undefined;
}

/**
 * The row a change moves: the subject, in a state the change starts from
 * (`HOLD_FROM` for a hold, `HELD` for a give-back), under its `when`.
 */
function moved(
  subject: TakedownSubject,
  { hold, when }: VisibilityChange,
): SQL | undefined {
  return and(holdable(subject, hold ? HOLD_FROM : HELD).where, when);
}

/**
 * One subject's visibility, held or given back, per subject type.
 */
const visibilityWrites: Record<
  TakedownSubject["subjectType"],
  (
    db: Db,
    subject: TakedownSubject,
    change: VisibilityChange,
  ) => BatchItem<"sqlite">
> = {
  entry: (db, subject, change) =>
    // batch-unguarded -- moves only a kit in the state this change starts from
    // (`moved`); one a moderator or its owner moved since stays as it is, and
    // the request's own row records what was held
    db
      .update(outfitEntries)
      .set({ moderationStatus: change.hold ? "hidden_pending_review" : "ok" })
      .where(moved(subject, change)),
  photo: (db, subject, change) =>
    // batch-unguarded -- moves only a photo in the state this change starts
    // from (`moved`); one moved since stays as it is, and the request's own row
    // records what was held
    db
      .update(entryPhotos)
      .set({ screenStatus: change.hold ? "hidden_pending_review" : "pending" })
      .where(moved(subject, change)),
};

export type TakedownConfirmResult = "confirmed" | "decided" | "not_found";

/**
 * A requester's confirm, which proves the request's address:
 * `confirmed_at` is what Block and decline all reads. A request past the
 * cap waited for it, and now does what it would have done at filing, by
 * the block and the valve as they stand when the claim runs. A repeat is
 * the first confirm; a request already decided stays decided.
 *
 * Every other statement in the batch acts only where this claim landed
 * (`confirmed_at` still NULL, the request still pending), so a confirm
 * that races itself sends each alert once, and one that races a decision
 * does nothing.
 */
export async function confirmTakedownRequest(
  db: PrimaryCoreDb,
  token: string,
  effects: { readonly oweWhere: OweEmailWhere; readonly purge: PurgeTags },
  now = nowSeconds(),
): Promise<TakedownConfirmResult> {
  const request = await firstRowWhere(
    db,
    takedownRequests,
    eq(takedownRequests.confirmTokenHash, await confirmTokenHash(token)),
  );
  if (request === undefined) return "not_found";
  // A blocked requester's link answers as any other's, and does nothing:
  // its request is not pending, so the claim below lands nowhere.
  const isBlocked = request.holdState === "blocked";
  if (!isBlocked && request.status !== "pending") return "decided";
  if (request.confirmedAt !== null) return "confirmed";
  // SA-L18: a confirm link lasts as long as the request's 48 hours, and
  // past them answers as an unknown link (owner, 2026-11-16).
  if (now > request.dueAt) return "not_found";
  const claim = and(
    eq(takedownRequests.id, request.id),
    isNull(takedownRequests.confirmedAt),
    eq(takedownRequests.status, "pending"),
  );
  // A request that already acted, or that hides nothing, waits on no
  // confirm: pressing it proves the address and does nothing else.
  if (request.holdState !== "confirm") {
    await db.update(takedownRequests).set({ confirmedAt: now }).where(claim);
    return "confirmed";
  }
  const subject = await requestSubjectOf(db, request);
  const keys = {
    requesterKey: request.requesterKey ?? inboxKey(request.requesterEmail),
    ipKey: request.ipKey ?? undefined,
  };
  const state = sql<HoldState>`(case when ${blockedSql(keys)} then 'blocked' when ${valveShutSql(now, subject)} then 'valve' else 'held' end)`;
  // This claim's moment, on a request still pending: a second press in
  // the same second whose batch lands after a decision acts on nothing.
  const row = rowOf(
    request.id,
    sql`(${eq(takedownRequests.confirmedAt, now)} and ${eq(takedownRequests.status, "pending")})`,
  );
  const acts = await rowActs(db, row, subject, now);
  const count = await requestsThisHour(db, now, request.id);
  await db.batch([
    // batch-unguarded -- a request another press confirmed or decided is not
    // claimed again; the acts and alerts after it are each tied to this claim's
    // own moment on the row (`row`), so they then match nothing
    db
      .update(takedownRequests)
      .set({ confirmedAt: now, holdState: state })
      .where(claim),
    ...acts,
    ...operatorAlerts(
      effects.oweWhere,
      new Uncounted("claimed"),
      { id: request.id, dueAt: request.dueAt, subject },
      row.alerts(now),
    ),
    ...valveAlerts(db, effects.oweWhere, { now, count }, row.owesSummary(now)),
  ]);
  await purgeIfHeld(db, { id: request.id, subject }, now, effects.purge);
  return "confirmed";
}

/**
 * One pending request as Review shows it. `subject` is what it is about
 * when that is ours: the photo filing recorded, else what `location`
 * names (`requestSubjectsOf`).
 */
export interface PendingTakedownRequest {
  readonly id: string;
  readonly requesterEmail: string;
  readonly signature: string;
  readonly location: string;
  readonly description: string | undefined;
  /**
  Who posted it, as the requester gave it (round 37 #59g): their word, never checked.
  */
  readonly posterUsername: string | undefined;
  /**
   * Whose it is: the handle of the runner whose kit the link names, read
   * from that kit, as every other Desk row's owner is; `undefined` for a
   * link that is not ours, a kit gone since, or an owner with no handle.
   */
  readonly owner: string | undefined;
  readonly subject: TakedownSubject | undefined;
  readonly createdAt: number;
  readonly dueAt: number;
  readonly due: string;
  /**
  What the limits decided; `undefined` for a link that is not ours whose operators were alerted one by one.
  */
  readonly holdState: HoldState | undefined;
  /**
  Its requester's open set (`requesterOpenOf`), across every page: what Block and decline all declines with it, and is held to.
  */
  readonly requesterOpen: RequesterOpen;
  /**
  Whether its receipt's link was pressed, so its address is proved and a block reaches it.
  */
  readonly isConfirmed: boolean;
  /**
  Whether it was filed with a network key, so a block reaches its network.
  */
  readonly hasNetworkKey: boolean;
  /**
   * The posting runner's other photos (D-117, R-145 c), when the link is
   * ours; `undefined` when it is not, since then nobody is known.
   */
  readonly otherPhotos: OtherPhotos | undefined;
  /**
   * Photos from any runner, private included, that match the linked one by
   * fingerprint (D-142, design 146); `undefined` when the link is not ours.
   */
  readonly photoMatches?: PhotoMatches | undefined;
  /**
   * The stored key of the photo the request names, for its tile on the
   * row (SA-M24); `undefined` for a kit, a link not ours, or a photo gone.
   */
  readonly subjectPhotoKey: string | undefined;
}

/**
 * A requester's open set, which Block and decline all is held to. Counted
 * across every page, so the question's "all N" is what the press declines.
 */
export interface RequesterOpen {
  readonly count: number;
  readonly newestAt: number;
  /**
  When the page read it: a press is refused once a request of the set was filed or settled since (`noneMovedSince`).
  */
  readonly readAt: number;
}

/**
The open set's rows, read beside the request they belong to.
*/
const OPEN_SET = "requester_open";

/**
The requests of a set read for what moved since the page, beside the press's own.
*/
const MOVED_SET = "requester_moved";

/**
 * No request with both the pressed request's keys was filed or settled in
 * a second after `readAt`. The count and newest time alone can still match
 * once one was settled and another filed in the read's own second; within
 * that second only those two hold the press. A pending request is never
 * deleted, so none leaves the set unseen. With either key missing, `=` is
 * never true: the set is the request alone, held by its own pending claim.
 */
function noneMovedSince(
  request: Readonly<{ requesterKey: string | null; ipKey: string | null }>,
  readAt: number,
): SQL {
  const moved = alias(takedownRequests, MOVED_SET);
  const column = (
    name: "requesterKey" | "ipKey" | "createdAt" | "resolvedAt",
  ) => qualified(moved, moved[name]);
  return sql`not exists (select 1 from ${takedownRequests} as ${sql.identifier(MOVED_SET)} where ${column("requesterKey")} = ${request.requesterKey} and ${column("ipKey")} = ${request.ipKey} and (${column("createdAt")} > ${readAt} or ${column("resolvedAt")} > ${readAt}))`;
}

/**
 * A request's open set, counted: the pending requests sharing both its
 * keys as filed, or it alone when either key is missing. `of` is a request
 * read (Block's) or the listed row's own columns (Review's), so both count
 * one set. Each count is a search by a key's index, once per listed row.
 */
function requesterOpenOf(
  of: Readonly<{ requesterKey: unknown; ipKey: unknown; createdAt: unknown }>,
) {
  const open = alias(takedownRequests, OPEN_SET);
  const alone = sql`(${of.requesterKey} is null or ${of.ipKey} is null)`;
  const from = sql`${takedownRequests} as ${sql.identifier(OPEN_SET)} where ${qualified(open, open.requesterKey)} = ${of.requesterKey} and ${qualified(open, open.status)} = 'pending' and ${qualified(open, open.ipKey)} = ${of.ipKey}`;
  return {
    openCount: sql<number>`(case when ${alone} then 1 else (select count(*) from ${from}) end)`,
    openNewestAt: sql<number>`(case when ${alone} then ${of.createdAt} else (select max(${qualified(open, open.createdAt)}) from ${from}) end)`,
  };
}

/**
 * What Review reads of a pending request: never the confirm token's hash.
 * Built on call, so its SQL is not made at module load.
 */
function listedColumns() {
  return {
    id: takedownRequests.id,
    requesterEmail: takedownRequests.requesterEmail,
    signature: takedownRequests.signature,
    location: takedownRequests.location,
    description: takedownRequests.description,
    posterUsername: takedownRequests.posterUsername,
    createdAt: takedownRequests.createdAt,
    dueAt: takedownRequests.dueAt,
    holdState: takedownRequests.holdState,
    ipKey: takedownRequests.ipKey,
    confirmedAt: takedownRequests.confirmedAt,
    ...requesterOpenOf({
      requesterKey: qualified(takedownRequests, takedownRequests.requesterKey),
      ipKey: qualified(takedownRequests, takedownRequests.ipKey),
      createdAt: qualified(takedownRequests, takedownRequests.createdAt),
    }),
  };
}

/**
Whether a request waits on its confirm: 1, after those that may act (0).
*/
const WAITS = sql<number>`(${takedownRequests.holdState} is 'confirm')`;

/**
 * A page's place in Review's order, `<waits>.<due_at>.<id>`: the last
 * request of the page before (`removalRequestsSearch` admits nothing else).
 */
function keyOfCursor(after: string) {
  const [waits, dueAt, id] = after.split(".", 3);
  return sql`(${Number(waits)}, ${Number(dueAt)}, ${id})`;
}

/**
The pending requests at or before (`<=`) or after (`>`) a page's place.
*/
function pendingFrom(after: string | undefined, side: ">" | "<="): SQL {
  const pending = eq(takedownRequests.status, "pending");
  if (after === undefined) return pending;
  const key = sql`(${WAITS}, ${takedownRequests.dueAt}, ${takedownRequests.id})`;
  return sql`${pending} and ${key} ${sql.raw(side)} ${keyOfCursor(after)}`;
}

/**
 * The open requests after `after` (from the top when there is none), those
 * that may act first and then those waiting on a confirm, each soonest
 * due first and then by id — the order an operator must work them in, and
 * one a page ends and the next starts on. Read on
 * `takedown_requests_status_due`.
 */
function listedRows(db: Db, limit: number, after: string | undefined) {
  return db
    .select(listedColumns())
    .from(takedownRequests)
    .where(pendingFrom(after, ">"))
    .orderBy(WAITS, asc(takedownRequests.dueAt), asc(takedownRequests.id))
    .limit(limit);
}

/**
 * One page of Review's removal requests. Keyed, not counted, so a request
 * decided or lapsed since moves no other past the page's place. One
 * confirmed since moves up to those that may act, where a pass from the
 * top reaches it.
 */
export async function pendingTakedownPage(
  db: Db,
  page: { readonly after?: string | undefined; readonly now?: number },
  limit = 50,
): Promise<{
  readonly requests: PendingTakedownRequest[];
  readonly next: string | undefined;
  readonly before: number;
}> {
  const { after, now = nowSeconds() } = page;
  // One past the page, to know whether there is a next one.
  const read = await listedRows(db, limit + 1, after);
  const last = read.length > limit ? read[limit - 1] : undefined;
  const before =
    after === undefined
      ? 0
      : counted(
          await db
            .select({ n: sql<number>`count(*)` })
            .from(takedownRequests)
            .where(pendingFrom(after, "<=")),
        );
  return {
    requests: await describedRows(db, read.slice(0, limit), now),
    next: last === undefined ? undefined : cursorAt(last),
    before,
  };
}

/**
A row's place as the next page's `after`.
*/
function cursorAt(row: {
  readonly holdState: string | null;
  readonly dueAt: number;
  readonly id: string;
}): string {
  const waits = row.holdState === "confirm" ? "1" : "0";
  return `${waits}.${String(row.dueAt)}.${row.id}`;
}

/**
 * The first `limit` open requests in Review's order
 * (`pendingTakedownPage` for the pages past them).
 */
export async function pendingTakedownRequests(
  db: Db,
  now = nowSeconds(),
  limit = 50,
): Promise<PendingTakedownRequest[]> {
  return describedRows(db, await listedRows(db, limit, undefined), now);
}

async function describedRows(
  db: Db,
  rows: Awaited<ReturnType<typeof listedRows>>,
  now: number,
): Promise<PendingTakedownRequest[]> {
  const subjects = await requestSubjectsOf(db, rows);
  const photoKeys = await subjectPhotoKeysOf(db, subjects);
  const listed = rows.map((row, index) => ({ row, subject: subjects[index] }));
  const owners = await ownersOf(db, subjects);
  const others = await otherPhotosOf(
    db,
    listed.flatMap(({ subject }) => subject ?? []),
  );
  const matches = await photoMatchesOf(
    db,
    listed.flatMap(({ subject }) => subject ?? []),
  );
  return listed.map(({ row, subject }) => ({
    id: row.id,
    requesterEmail: row.requesterEmail,
    signature: row.signature,
    location: row.location,
    description: row.description ?? undefined,
    posterUsername: row.posterUsername ?? undefined,
    owner: subject && owners.get(subject.entryId),
    subject,
    otherPhotos:
      subject && others.get(`${subject.subjectType}:${subject.subjectId}`),
    photoMatches:
      subject && matches.get(`${subject.subjectType}:${subject.subjectId}`),
    subjectPhotoKey: subject && photoKeys.get(subject.subjectId),
    createdAt: row.createdAt,
    dueAt: row.dueAt,
    due: removalDueLabel(row.dueAt, now),
    holdState: row.holdState ?? undefined,
    requesterOpen: {
      count: row.openCount,
      newestAt: row.openNewestAt,
      readAt: now,
    },
    isConfirmed: row.confirmedAt !== null,
    hasNetworkKey: row.ipKey !== null,
  }));
}

/**
How many requests are pending in all, listed or not.
*/
export async function pendingTakedownCount(db: Db): Promise<number> {
  return counted(
    await db
      .select({ n: sql<number>`count(*)` })
      .from(takedownRequests)
      .where(eq(takedownRequests.status, "pending")),
  );
}

/**
 * A request the lapse sweep declined (`declineLapsedRequests`): for its
 * lapsed confirm, by no operator. A removal whose own takedown landed
 * before the sweep still claims it, so the requester is told.
 */
export function lapsedBySweep(): SQL {
  return sql`(${takedownRequests.status} = 'declined' and ${takedownRequests.declineReason} = ${LAPSED_REASON} and ${takedownRequests.resolvedBy} is null)`;
}

/**
 * Declines, by no operator and with no email, each request still waiting
 * on its confirm (`hold_state` 'confirm') past its 48 hours: it hid
 * nothing, so it gives nothing back. Re-runnable (law 1). Skips one whose
 * Take it down is on record: that decision is still to be claimed, and the
 * requester told.
 */
export async function declineLapsedRequests(
  db: Db,
  now = nowSeconds(),
): Promise<void> {
  const undecided = notExists(takedownOnRecord(db));
  await db
    .update(takedownRequests)
    .set({ status: "declined", declineReason: LAPSED_REASON, resolvedAt: now })
    .where(
      and(
        eq(takedownRequests.status, "pending"),
        eq(takedownRequests.holdState, "confirm"),
        lt(takedownRequests.dueAt, now),
        undecided,
      ),
    );
}

/**
 * A Take it down recorded for the request a statement reads: an audit row
 * on the subject the request stored, whose reason carries its notice
 * (`removalRequestNotice`). By `moderation_actions_subject`, so a seek.
 * A request that stored no subject has none.
 */
function takedownOnRecord(db: Db) {
  const request = (column: SQLiteColumn) => qualified(takedownRequests, column);
  const action = (column: SQLiteColumn) => qualified(moderationActions, column);
  return db
    .select({ one: sql`1` })
    .from(moderationActions)
    .where(
      sql`${action(moderationActions.action)} = 'takedown' and ${action(moderationActions.subjectType)} = ${request(takedownRequests.subjectType)} and ${action(moderationActions.subjectId)} = ${request(takedownRequests.subjectId)} and ${action(moderationActions.reason)} like '%' || ${removalRequestNotice("")} || ${request(takedownRequests.id)}`,
    );
}

/**
 * The handle of each named kit's author, by kit id, an `IN` list at a
 * time; a kit gone, or an author with no handle yet, is not in it.
 */
async function ownersOf(
  db: Db,
  subjects: readonly (TakedownSubject | undefined)[],
): Promise<Map<string, string>> {
  const entryIds = namedIds(subjects, (subject) => subject.entryId);
  // The author's handle as a column of the kit's own row, by
  // `user_profiles`' primary key.
  const handle = sql<
    string | null
  >`(select ${userProfiles.username} from ${userProfiles} where ${qualified(userProfiles, userProfiles.userId)} = ${qualified(outfitEntries, outfitEntries.userId)})`;
  const kits = await readInChunks(entryIds, (chunk) =>
    db
      .select({ entryId: outfitEntries.id, handle })
      .from(outfitEntries)
      .where(inArray(outfitEntries.id, chunk)),
  );
  return new Map(
    kits.flatMap((kit) =>
      kit.handle === null ? [] : [[kit.entryId, kit.handle]],
    ),
  );
}

/**
 * What Review showed of a request when Block and decline all was pressed
 * on it: whether it was confirmed, and its requester's open set.
 */
export type BlockShown = Readonly<{ isConfirmed: boolean }> & RequesterOpen;

export type BlockResult =
  | {
      readonly status: "blocked";
      readonly declined: number;
      readonly declinedIds: readonly string[];
      /**
      The keys now in `takedown_blocks`: the network's, and the address's only once the request confirmed it.
      */
      readonly keysBlocked: readonly ("email" | "ip")[];
    }
  | { readonly status: "decided" }
  | { readonly status: "not_found" };

/**
 * Block and decline all, for a request still pending: it and the pending
 * requests sharing both its keys are declined with no outcome email, and
 * what each hid is given back. Its network's key is blocked, and its
 * address's only when this request was confirmed from its receipt's link.
 *
 * One batch: the pressed request's decline first, then the others' and the
 * blocks, each only where that one landed, then the give-backs, so each
 * sees none of these still pending on its subject. A request with a Take it
 * down on record is not declined.
 *
 * **Held to what the page showed** (`shown`): a press after the request was
 * confirmed or its open set moved changes nothing and is refused, so the
 * page reloads and asks again.
 */
export async function blockAndDeclineAll(
  db: PrimaryCoreDb,
  actorId: string,
  pressed: Readonly<{ requestId: string; shown: BlockShown }>,
  now = nowSeconds(),
): Promise<BlockResult> {
  const request = await firstRowWhere(
    db,
    takedownRequests,
    eq(takedownRequests.id, pressed.requestId),
  );
  if (request === undefined) return { status: "not_found" };
  // A request no longer pending declines nothing below, and so answers
  // `decided` from the read-back.
  const keysBlocked = [
    ...(request.confirmedAt === null ? [] : (["email"] as const)),
    ...(request.ipKey === null ? [] : (["ip"] as const)),
  ];
  const keyOf = {
    email: request.requesterKey ?? inboxKey(request.requesterEmail),
    ip: request.ipKey,
  };
  // A row this block's batch declined.
  const declinedHere = and(
    eq(takedownRequests.status, "declined"),
    eq(takedownRequests.declineReason, blockedReason()),
    eq(takedownRequests.resolvedAt, now),
    eq(takedownRequests.resolvedBy, actorId),
  );
  // The pressed request declined by this batch's own first statement:
  // what every other statement is held to.
  const pressedOpen = and(eq(takedownRequests.id, request.id), declinedHere);
  // The pressed request's decline is held to its open set, itself included,
  // still being the one the page showed.
  const open = requesterOpenOf(request);
  const asShown = and(
    sql`${open.openCount} = ${pressed.shown.count}`,
    sql`${open.openNewestAt} = ${pressed.shown.newestAt}`,
    pressed.shown.isConfirmed
      ? isNotNull(takedownRequests.confirmedAt)
      : isNull(takedownRequests.confirmedAt),
    noneMovedSince(request, pressed.shown.readAt),
  );
  // The rest of the open set, by its keys as filed. `=` against a
  // missing network key is never true, so with none the pressed request
  // is declined alone.
  const others = await db
    .select()
    .from(takedownRequests)
    .where(
      and(
        ne(takedownRequests.id, request.id),
        eq(takedownRequests.status, "pending"),
        sql`${takedownRequests.requesterKey} = ${request.requesterKey}`,
        sql`${takedownRequests.ipKey} = ${request.ipKey}`,
      ),
    );
  const stillOpen = exists(rowsWhere(db, takedownRequests, pressedOpen));
  const declined = [...others, request];
  const subjects = await requestSubjectsOf(db, declined);
  const named = declined.map((row, index) =>
    takedownSubjectNamed(row, subjects[index]),
  );
  // Each decline also waits on no Take it down recorded for its request.
  const decline = (index: number, also?: SQL) => {
    const row = declined[index] ?? request;
    return db
      .update(takedownRequests)
      .set({
        status: "declined",
        declineReason: blockedReason(),
        resolvedAt: now,
        resolvedBy: actorId,
      })
      .where(
        and(
          eq(takedownRequests.id, row.id),
          eq(takedownRequests.status, "pending"),
          notTakenDown(row.id, named[index]),
          also,
        ),
      );
  };
  const giveBacks = declined.flatMap((row, index) => {
    const subject = subjects[index];
    return subject === undefined
      ? []
      : [releaseHoldWrites(db, { id: row.id, declinedAt: now }, subject)];
  });
  const block = (kind: "email" | "ip") =>
    // batch-unguarded -- a key already blocked stays blocked, and none is
    // blocked unless the pressed request is still open, as the decline asks
    db
      .insert(takedownBlocks)
      .select(
        db
          // Each value aliased as the column it fills.
          .select({
            key: sql`${keyOf[kind]}`.as(takedownBlocks.key.name),
            kind: sql`${kind}`.as(takedownBlocks.kind.name),
            createdAt: sql`${now}`.as(takedownBlocks.createdAt.name),
            createdBy: sql`${actorId}`.as(takedownBlocks.createdBy.name),
          })
          .from(takedownRequests)
          .where(pressedOpen),
      )
      .onConflictDoNothing();
  await db.batch([
    // batch-unguarded -- the pressed request, declined only while pending with
    // no take-down recorded for it; the declines, blocks and give-backs after
    // it each ask that this one landed, and the read after the batch says which
    // did
    decline(others.length, asShown),
    // batch-unguarded -- each of the requester's other requests is declined
    // only while it is still pending, has no take-down recorded and the pressed
    // one's decline landed (`stillOpen`); one decided in between stays as
    // decided
    ...others.map((_row, index) => decline(index, stillOpen)),
    ...keysBlocked.map((kind) => block(kind)),
    ...giveBacks.map(([notice]) => notice),
    ...giveBacks.map(([, giveBack]) => giveBack),
  ]);
  const ids = declined.map((row) => row.id);
  const landed = await readInChunks(ids, (chunk) =>
    columnWhere(
      db,
      takedownRequests,
      takedownRequests.id,
      and(inArray(takedownRequests.id, chunk), declinedHere),
    ),
  );
  const declinedIds = ids.filter((id) => landed.includes(id));
  if (!declinedIds.includes(request.id)) {
    return movedSince(db, request.id, asShown);
  }
  return {
    status: "blocked",
    declined: declinedIds.length,
    declinedIds,
    keysBlocked,
  };
}

/**
 * Why a block whose pressed request did not decline acted on nothing: the
 * request is still pending but no longer as the page showed it (refused,
 * so the page reloads), or a decision settled it first.
 */
async function movedSince(
  db: Db,
  requestId: string,
  asShown: SQL | undefined,
): Promise<BlockResult> {
  const moved = await columnWhere(
    db,
    takedownRequests,
    takedownRequests.id,
    and(
      eq(takedownRequests.id, requestId),
      eq(takedownRequests.status, "pending"),
      sql`not ${asShown}`,
    ),
  );
  if (moved.length > 0) throw changedSinceLoaded();
  return { status: "decided" };
}

/**
 * No Take it down recorded for the request: an audit row on the subject
 * it names (`takedownSubjectNamed`) whose reason carries the request's
 * notice (`removalRequestNotice`). Always true of a request naming
 * nothing of ours.
 */
function notTakenDown(
  requestId: string,
  subject: ReturnType<typeof takedownSubjectNamed>,
): SQL | undefined {
  if (subject === undefined) return undefined;
  return sql`not exists (select 1 from ${moderationActions} where ${and(
    eq(moderationActions.action, "takedown"),
    eq(moderationActions.subjectType, subject.subjectType),
    eq(moderationActions.subjectId, subject.subjectId),
    like(moderationActions.reason, `%${removalRequestNotice(requestId)}`),
  )})`;
}

/**
The reason a request recorded when its confirm link lapsed unpressed; no email carries it.
*/
const LAPSED_REASON = "Not confirmed";
