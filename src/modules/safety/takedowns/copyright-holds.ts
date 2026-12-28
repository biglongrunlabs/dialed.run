/**
 * A copyright takedown's 30 days (D-130): `copyright_holds`.
 *
 * The material is hidden, not deleted, so a valid counter-notice can put
 * it back 10 to 14 business days after it arrives (17 U.S.C.
 * §512(g)(2)(C)). The daily sweep restores on the 12th weekday, inside
 * that window even with two federal holidays in it. With no
 * counter-notice, it deletes the material 30 days after the takedown.
 *
 * A court action is a litigation hold (D-146): deleting the subject of a
 * pending suit risks a spoliation claim, so only the Desk ends it.
 *
 * The hide is a `removed` status that a report's hide and a review's
 * Approve leave alone, so only this file's restore brings one back.
 */
import type { PrimaryCoreDb } from "../../../env";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import {
  copyrightHolds,
  entryPhotos,
  heldTakeDowns,
  moderationActions,
  outfitEntries,
  reviewQueue,
  takedownRequests,
  userProfiles,
} from "../../../db/schema-core";
import { readInChunks } from "../../../lib/chunked";
import { newUlid } from "../../../lib/ids";
import { nowSeconds } from "../../../lib/now";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { qualified } from "../../../lib/sql/qualified";
import { rowWhere } from "../../../lib/sql/row-where";

import { hiddenNoticeTo } from "../notices";
import { openedUnderBar, settleOpenReviews } from "../review";
import { heldPhotoStatus, isCopyrightTakedown } from "../rules";

type Db = ReturnType<typeof drizzle<Record<string, never>>>;

export type HeldSubjectType =
  (typeof copyrightHolds.$inferSelect)["subjectType"];

const DAY_SECONDS = 24 * 60 * 60;

/**
 * A statement that fails its whole batch when a hold `holds` picks out
 * exists as the batch runs, for a delete a live hold refuses: it
 * blanks the hold's NOT NULL status, so one match fails the batch and none
 * changes nothing. `isHeldRefusal` names the failure.
 */
export function failsWhileHeld(
  // Wider than this file's `Db`, so the feed's handle fits as well.
  db: ReturnType<typeof drizzle>,
  holds: SQL | undefined,
) {
  // batch-unguarded -- the reverse of a guard: no live hold is the usual
  // case and changes nothing, which lets the delete through, and one match
  // fails the whole batch on the NOT NULL status. `guarded()` stops a batch
  // on a miss, so it cannot say this
  return db
    .update(copyrightHolds)
    .set({ status: sql`null` })
    .where(holds);
}

/**
 * Whether an error is `failsWhileHeld`'s: SQLite's NOT NULL text for the
 * hold's status, wherever D1 or a wrapper puts it in the message.
 */
export function isHeldRefusal(error: unknown): boolean {
  const text = String(error);
  return text.includes("NOT NULL") && text.includes("copyright_holds.status");
}

/**
Thirty days from the takedown to the purge (D-130).
*/
export const COPYRIGHT_HOLD_SECONDS = 30 * DAY_SECONDS;

/**
The weekday after a counter-notice on which the material comes back.
*/
export const RESTORE_WEEKDAYS = 12;

/**
 * 00:00 UTC of the 12th weekday after `at`'s UTC day. Day 0 of the epoch
 * was a Thursday, so `(day + 4) % 7` is the weekday with Sunday as 0.
 */
export function restoreDayAfter(at: number): number {
  let day = Math.floor(at / DAY_SECONDS);
  for (let counted = 0; counted < RESTORE_WEEKDAYS;) {
    day += 1;
    const weekday = (day + 4) % 7;
    if (weekday !== 0 && weekday !== 6) counted += 1;
  }
  return day * DAY_SECONDS;
}

export interface CopyrightHoldRecord {
  readonly moderationActionId: string;
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
  readonly ownerId: string;
  readonly entryId: string;
}

/**
 * The takedown's hide, as statements for its batch: the hold, and the
 * subject moved to `removed` from whatever it was.
 *
 * Both are guarded, and the caller answers `already_removed` on a miss
 * (`commit`'s `{ ok: false }`), with nothing written — no audit row, no
 * notice, no strike:
 *
 * - the hold lands only as the subject's one live hold: a second takedown
 *   planned beside it finds `copyright_holds_live_subject` taken;
 * - the hide only while the subject is there (#1605): a Remove or the
 *   runner's own delete that lands between the read and this batch
 *   leaves nothing to hide, and no hold opens over deleted material.
 */
function copyrightHoldWrites(
  db: Db,
  record: CopyrightHoldRecord,
  now = nowSeconds(),
): [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] {
  const hold = db
    .insert(copyrightHolds)
    .values({
      id: newUlid(),
      ...record,
      status: "hidden",
      hiddenAt: now,
      purgeAt: now + COPYRIGHT_HOLD_SECONDS,
    })
    .onConflictDoNothing();
  return [
    ...guarded(db, hold, "one-live-hold"),
    ...guarded(
      db,
      heldOutOfSight(db, record.subjectType, record.subjectId),
      "held-subject",
    ),
  ];
}

/**
 * A held subject out of every reader's sight: its own column moved to
 * `removed`, from whatever it was. A take-down of material a hold keeps
 * moves it the same way, since that hold may be on its kit or a photo.
 */
function heldOutOfSight(
  db: Db,
  subjectType: HeldSubjectType,
  subjectId: string,
) {
  return hideWriters[subjectType](db, subjectId);
}

const hideWriters = {
  entry: (db: Db, subjectId: string) =>
    db
      .update(outfitEntries)
      .set({ moderationStatus: "removed" })
      .where(eq(outfitEntries.id, subjectId)),
  photo: (db: Db, subjectId: string) =>
    db
      .update(entryPhotos)
      .set({ screenStatus: heldPhotoStatus })
      .where(eq(entryPhotos.id, subjectId)),
} as const satisfies Record<
  HeldSubjectType,
  (db: Db, subjectId: string) => BatchItem<"sqlite">
>;

/**
 * A hold's statuses while it is live: the material is hidden, or its
 * delete is owed. A runner's own delete and the account purge wait on the
 * same set.
 */
export const LIVE_HOLD = ["hidden", "purging"] as const;

/**
 * How a takedown goes, as the holds see it (D-130):
 *
 * - `keep`: the bytes stay. A copyright takedown opens a hold; any other
 *   take-down of material a live hold keeps records its own
 *   `held_take_downs` row. A repeat fails its batch's guards.
 * - `none`: nothing held it at the read, so the caller deletes it, with
 *   `whileNotKept` in the same batch to refuse the delete if a hold
 *   opened since (`isHeldRefusal`); the caller then plans again. A
 *   quarantine is always `none`: it keeps its own copy (D-70).
 *
 * `statements` take the audit row's id, which the caller mints.
 */
export type TakeDownHold =
  | {
      readonly kind: "none";
      readonly whileNotKept: readonly BatchItem<"sqlite">[];
    }
  | {
      readonly kind: "keep";
      readonly statements: (
        actionId: string,
      ) => [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];
    };

interface TakeDownRequest {
  readonly actorId: string;
  readonly action: "remove" | "quarantine" | "takedown";
  readonly reason: Parameters<typeof isCopyrightTakedown>[1];
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
}

export async function takeDownHoldOf(
  db: Db,
  input: TakeDownRequest,
  target: { readonly ownerId: string; readonly entryId: string },
): Promise<TakeDownHold> {
  const subject = { ...input, entryId: target.entryId };
  if (isCopyrightTakedown(input.action, input.reason)) {
    return {
      kind: "keep",
      statements: (moderationActionId) =>
        copyrightHoldWrites(db, {
          moderationActionId,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          ownerId: target.ownerId,
          entryId: target.entryId,
        }),
    };
  }
  if (input.action === "quarantine") return { kind: "none", whileNotKept: [] };
  if (!(await isKept(db, subject))) {
    return {
      kind: "none",
      whileNotKept: [failsWhileHeld(db, covering(subject))],
    };
  }
  return {
    kind: "keep",
    statements: (actionId) => [
      ...takenDownWrite(db, { ...subject, ownerId: target.ownerId }, actionId),
      // Guarded like the copyright hide: a subject gone since the read
      // (a hold restored, then an ordinary Remove) records nothing.
      ...guarded(
        db,
        heldOutOfSight(db, input.subjectType, input.subjectId),
        "kept-subject",
      ),
      settleOpenReviews(
        db,
        input.subjectType,
        [input.subjectId],
        input.actorId,
      ),
      ...(input.subjectType === "entry"
        ? [
            settleOpenReviews(
              db,
              "photo",
              db
                .select({ id: entryPhotos.id })
                .from(entryPhotos)
                .where(eq(entryPhotos.entryId, target.entryId)),
              input.actorId,
            ),
          ]
        : []),
    ],
  };
}

/**
 * What the daily sweep owes after its restore: the holds to purge, and
 * what was taken down under a hold that has ended. The second is read
 * after the purge claim, so a kit whose hold is purging now waits for the
 * next sweep.
 */
export async function sweepClaims(
  db: Db,
  now = nowSeconds(),
): Promise<{
  readonly purges: ClaimedPurge[];
  readonly takenDown: TakenDownSubject[];
}> {
  await forgetGoneTakeDowns(db);
  const purges = await claimDuePurges(db, now);
  return { purges, takenDown: await takenDownSubjectsDue(db) };
}

/**
 * Not a takedown a restore undid, for the author's "removed" band. A
 * restored hold whose subject was also taken down while held drops its
 * band too: that take-down has a band of its own.
 */
export function notRestored(actionId: SQLiteColumn): SQL {
  return sql`not exists (select 1 from ${copyrightHolds} where ${copyrightHolds.moderationActionId} = ${actionId} and ${copyrightHolds.status} = 'restored')`;
}

/**
 * A subject a take-down names: the kit, or a photo with the kit it is on.
 */
interface KeptSubject {
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
  readonly entryId: string;
}

/**
 * The live holds whose material a take-down of `subject` would delete: a
 * hold on the subject itself, a hold on the kit a photo is on, and, for a
 * kit, a hold on any of its photos. Every such hold names the same kit.
 */
function covering(subject: KeptSubject): SQL | undefined {
  const onTheKit = and(
    inArray(copyrightHolds.status, [...LIVE_HOLD]),
    eq(copyrightHolds.entryId, subject.entryId),
  );
  return subject.subjectType === "entry"
    ? onTheKit
    : and(
        onTheKit,
        or(
          eq(copyrightHolds.subjectType, "entry"),
          eq(copyrightHolds.subjectId, subject.subjectId),
        ),
      );
}

async function isKept(db: Db, subject: KeptSubject): Promise<boolean> {
  const rows = await db
    .select({ id: copyrightHolds.id })
    .from(copyrightHolds)
    .where(covering(subject))
    .limit(1);
  return rows.length > 0;
}

/**
 * A take-down of held material, for its batch: its own `held_take_downs`
 * row, so no hold's end gives the subject back, and the sweep deletes it
 * once no live hold keeps its kit (`takenDownSubjectsDue`).
 *
 * Guarded on no row naming this subject yet (#1606), so a second
 * take-down of it rolls back whole, audit row and notices included. A
 * take-down of a kit and one of its photo are not repeats of each other.
 */
function takenDownWrite(
  db: Db,
  subject: KeptSubject & { readonly ownerId: string },
  actionId: string,
  now = nowSeconds(),
) {
  const named = and(
    eq(heldTakeDowns.subjectType, subject.subjectType),
    eq(heldTakeDowns.subjectId, subject.subjectId),
  );
  const firstOfIt = notExists(
    db
      .select({ one: sql`1` })
      .from(heldTakeDowns)
      .where(named),
  );
  const row = rowWhere(
    heldTakeDowns,
    {
      actionId,
      subjectType: subject.subjectType,
      subjectId: subject.subjectId,
      entryId: subject.entryId,
      ownerId: subject.ownerId,
      createdAt: now,
    },
    firstOfIt,
  );
  return guarded(db, db.insert(heldTakeDowns).select(row), "held-take-down");
}

/**
 * What a take-down made under a hold is owed once no live hold keeps the
 * kit: its subject, deleted with the statements a Remove uses. Only
 * while the subject is still there, so each is listed until its delete
 * lands, and never again.
 */
interface TakenDownSubject {
  readonly actionId: string;
  readonly actorId: string;
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
  /**
  The kit's runner and the kit: what the delete owes R2 for.
  */
  readonly ownerId: string;
  readonly entryId: string;
}

/**
The most take-downs one sweep deletes; the rest wait for the next.
*/
const TAKEN_DOWN_PER_SWEEP = 50;

/**
Whether a `held_take_downs` row's subject is still there.
*/
function stillThere(): SQL {
  const row = heldTakeDowns;
  return sql`(case ${qualified(row, row.subjectType)} when 'entry' then exists (select 1 from ${outfitEntries} where ${qualified(outfitEntries, outfitEntries.id)} = ${qualified(row, row.subjectId)}) else exists (select 1 from ${entryPhotos} where ${qualified(entryPhotos, entryPhotos.id)} = ${qualified(row, row.subjectId)}) end)`;
}

/**
 * The rows whose subject is gone, deleted: nothing is left for them to
 * keep from a give-back or to owe a delete, so they do not outlive it.
 */
async function forgetGoneTakeDowns(db: Db): Promise<void> {
  await db.delete(heldTakeDowns).where(sql`not ${stillThere()}`);
}

async function takenDownSubjectsDue(db: Db): Promise<TakenDownSubject[]> {
  const row = heldTakeDowns;
  const kitHeld = sql`exists (select 1 from ${copyrightHolds} where ${qualified(copyrightHolds, copyrightHolds.entryId)} = ${qualified(row, row.entryId)} and ${qualified(copyrightHolds, copyrightHolds.status)} in ('hidden', 'purging'))`;
  return db
    .select({
      actionId: row.actionId,
      actorId: moderationActions.actorId,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      ownerId: row.ownerId,
      entryId: row.entryId,
    })
    .from(row)
    .innerJoin(moderationActions, eq(moderationActions.id, row.actionId))
    .where(and(sql`not ${kitHeld}`, stillThere()))
    .limit(TAKEN_DOWN_PER_SWEEP);
}

export type CounterNoticeOutcome =
  | {
      readonly outcome: "recorded";
      readonly counterNoticeAt: number;
      readonly restoreAt: number;
    }
  | { readonly outcome: "already" | "before_hidden" | "gone" };

/**
 * The Desk's "Counter-notice received", on the day it arrived
 * (`YYYY-MM-DD`, kept as its 00:00 UTC). Only on a hold still hidden, and
 * once. A day before the hide is refused here, since only this `WHERE`
 * knows when the hold began.
 */
export async function recordCounterNotice(
  db: Db,
  actorId: string,
  holdId: string,
  receivedOn: string,
): Promise<CounterNoticeOutcome> {
  const counterNoticeAt = Date.parse(`${receivedOn}T00:00:00Z`) / 1000;
  const restoreAt = restoreDayAfter(counterNoticeAt);
  const landed = await db
    .update(copyrightHolds)
    .set({ counterNoticeAt, counterNoticeBy: actorId, restoreAt })
    .where(
      and(
        eq(copyrightHolds.id, holdId),
        eq(copyrightHolds.status, "hidden"),
        isNull(copyrightHolds.counterNoticeAt),
        lt(copyrightHolds.hiddenAt, counterNoticeAt + DAY_SECONDS),
      ),
    )
    .returning({ id: copyrightHolds.id });
  if (landed.length > 0) {
    return { outcome: "recorded", counterNoticeAt, restoreAt };
  }
  const hold = await hiddenHold(db, holdId);
  if (hold === undefined) return { outcome: "gone" };
  return {
    outcome: hold.counterNoticeAt === null ? "before_hidden" : "already",
  };
}

export type CourtActionOutcome =
  | { readonly outcome: "recorded"; readonly courtActionAt: number }
  | { readonly outcome: "already" | "no_counter_notice" | "gone" };

/**
 * The Desk's "Court action filed": the sender says they have gone to
 * court, so the restore is cancelled and the purge with it — a litigation
 * hold until the Desk ends the case (D-146). Only once a counter-notice
 * is recorded, and only before the sweep has restored it.
 */
export async function recordCourtAction(
  db: Db,
  actorId: string,
  holdId: string,
  now = nowSeconds(),
): Promise<CourtActionOutcome> {
  const landed = await db
    .update(copyrightHolds)
    .set({ courtActionAt: now, courtActionBy: actorId })
    .where(
      and(
        eq(copyrightHolds.id, holdId),
        eq(copyrightHolds.status, "hidden"),
        isNotNull(copyrightHolds.counterNoticeAt),
        isNull(copyrightHolds.courtActionAt),
      ),
    )
    .returning({ id: copyrightHolds.id });
  if (landed.length > 0) return { outcome: "recorded", courtActionAt: now };
  const hold = await hiddenHold(db, holdId);
  if (hold === undefined) return { outcome: "gone" };
  return {
    outcome: hold.counterNoticeAt === null ? "no_counter_notice" : "already",
  };
}

/**
Why a Desk action did not land: the hold, if it is still hidden.
*/
async function hiddenHold(db: Db, holdId: string) {
  const [hold] = await db
    .select({ counterNoticeAt: copyrightHolds.counterNoticeAt })
    .from(copyrightHolds)
    .where(
      and(eq(copyrightHolds.id, holdId), eq(copyrightHolds.status, "hidden")),
    );
  return hold;
}

/**
 * The sweep's restore: every hidden hold whose day has come and has no
 * court action is claimed `restored` with this firing's moment as
 * `settled_at`, then the subjects those claims name — and only those —
 * go back from `removed` (`restoreBatch`). A sweep that runs twice claims
 * nothing the second time, so it gives nothing back.
 */
export async function restoreDueHolds(
  db: PrimaryCoreDb,
  now = nowSeconds(),
): Promise<void> {
  const due = and(
    eq(copyrightHolds.status, "hidden"),
    isNull(copyrightHolds.courtActionAt),
    lte(copyrightHolds.restoreAt, now),
  );
  await restoreBatch(db, due, { settledAt: now });
}

/**
 * Restores the holds `where` names, each chunk's claim and give-backs in
 * one batch.
 *
 * - It gives back only what its own claim restored (`restoredNow`), and
 *   never a subject another live hold names.
 * - A subject with an open Review row, or a pending removal request that
 *   may hide it, goes back to `hidden_pending_review` and its author is
 *   told; the decision on that row or request gives it back.
 * - The rest go back as public: an entry `ok`, a photo `pending`, never
 *   `pass`, so screening looks at it again.
 * - A subject taken down while held, or a photo whose kit was, is not
 *   given back (`notTakenDown`); the sweep deletes it.
 *
 * The claim, not the read before it, decides which holds are restored.
 */
async function restoreBatch(
  db: PrimaryCoreDb,
  where: SQL | undefined,
  settle: Settle,
): Promise<readonly { readonly id: string }[]> {
  const due = await holdsDue(db, where);
  return readInChunks(due, async (holds) =>
    restoreChunk(db, { where, holds, settle }),
  );
}

async function holdsDue(
  db: PrimaryCoreDb,
  where: SQL | undefined,
): Promise<readonly HoldDue[]> {
  return db
    .select({
      id: copyrightHolds.id,
      subjectType: copyrightHolds.subjectType,
      subjectId: copyrightHolds.subjectId,
      ownerId: copyrightHolds.ownerId,
    })
    .from(copyrightHolds)
    .where(where);
}

/**
 * One batch of the sweep's restore: the claim of these holds, their
 * give-backs and notices. A hold another pass settled first is not
 * claimed, and the rest go on without it.
 */
async function restoreChunk(db: PrimaryCoreDb, restore: Restore) {
  const { claim, after } = restoreStatements(db, restore);
  const [claimed] = await db.batch([claim, ...after]);
  return claimed;
}

/**
 * A restore's statements: the claim of the holds, then the give-backs
 * and notices, which find their subjects through that claim
 * (`restoredNow`), and each notice asks `restoredHere`.
 */
function restoreStatements(db: Db, restore: Restore) {
  const { where, holds, settle } = restore;
  const ids = holds.map((hold) => hold.id);
  // batch-unguarded -- the claim: a hold not due, or settled by another pass
  // first, is not restored; the sweep goes on with the rest, and a case's
  // restore guards it where it batches it (`restoreAfterCase`)
  const claim = db
    .update(copyrightHolds)
    .set({ status: "restored", ...settle })
    .where(and(where, inArray(copyrightHolds.id, ids)))
    .returning({ id: copyrightHolds.id });
  const after: BatchItem<"sqlite">[] = [
    ...giveBacks(db, restoredNow(ids, settle.settledAt)),
    ...holds.map((hold) =>
      hiddenNoticeTo(
        db,
        { userId: hold.ownerId },
        hold,
        sql`${restoredHere(restoredNow([hold.id], settle.settledAt))} and ${inReview[hold.subjectType](hold.subjectId)}`,
      ),
    ),
  ];
  return { claim, after };
}

interface Restore {
  readonly where: SQL | undefined;
  readonly holds: readonly HoldDue[];
  readonly settle: Settle;
}

interface Settle {
  readonly settledAt: number;
  readonly caseClosedBy?: string;
}

/**
A hold a restore's read named: its subject, and the owner its notice goes to.
*/
interface HoldDue {
  readonly id: string;
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
  readonly ownerId: string;
}

/**
 * Which of `ids` this batch's claim restored, and may give back: claimed
 * `restored` at `settledAt`, its subject not taken down while held.
 */
function restoredNow(ids: readonly string[], settledAt: number): SQL {
  return sql`${and(
    inArray(copyrightHolds.id, ids),
    eq(copyrightHolds.status, "restored"),
    eq(copyrightHolds.settledAt, settledAt),
    notTakenDown(),
  )}`;
}

/**
 * The give-back of what a claim restored, per subject type: to review
 * first where something still holds it, then the rest to public. The
 * first moves its rows off `removed`, so the second cannot touch them.
 */
function giveBacks(db: Db, claim: SQL) {
  const entriesBack = and(
    eq(outfitEntries.moderationStatus, "removed"),
    inArray(outfitEntries.id, restoredBy(db, "entry", claim)),
    notUnderLiveHold(db, "entry", qualified(outfitEntries, outfitEntries.id)),
  );
  const photosBack = and(
    eq(entryPhotos.screenStatus, heldPhotoStatus),
    inArray(entryPhotos.id, restoredBy(db, "photo", claim)),
    notUnderLiveHold(db, "photo", qualified(entryPhotos, entryPhotos.id)),
  );
  const entryHeld = stillHeld(
    "entry",
    qualified(outfitEntries, outfitEntries.id),
  );
  const photoHeld = stillHeld("photo", qualified(entryPhotos, entryPhotos.id));
  // batch-unguarded -- back to review: only a kit this claim restored
  // that something else still holds; with none there is nothing to move
  const kitsToReview = db
    .update(outfitEntries)
    .set({ moderationStatus: "hidden_pending_review" })
    .where(and(entriesBack, entryHeld));
  // batch-unguarded -- back to review: only a photo this claim restored
  // that something else still holds; with none there is nothing to move
  const photosToReview = db
    .update(entryPhotos)
    .set({ screenStatus: "hidden_pending_review" })
    .where(and(photosBack, photoHeld));
  // batch-unguarded -- back to public: the kits this claim restored that
  // `kitsToReview` did not move; with none there is nothing to move
  const kitsToPublic = db
    .update(outfitEntries)
    .set({ moderationStatus: "ok" })
    .where(entriesBack);
  // batch-unguarded -- back to screening: the photos this claim restored
  // that `photosToReview` did not move; with none there is nothing to move
  const photosToPublic = db
    .update(entryPhotos)
    .set({ screenStatus: "pending" })
    .where(photosBack);
  return [kitsToReview, kitsToPublic, photosToReview, photosToPublic] as const;
}

/**
 * No live copyright hold names the subject: a subject a takedown has hidden
 * again since is that hold's to give back, not this restore's. Asked by
 * type and id, as `copyright_holds_live_subject` keys a live hold, so the
 * lookup seeks on that index.
 */
function notUnderLiveHold(
  db: Db,
  subjectType: HeldSubjectType,
  subjectId: SQL,
): SQL {
  const live = and(
    eq(copyrightHolds.subjectType, subjectType),
    eq(copyrightHolds.subjectId, subjectId),
    inArray(copyrightHolds.status, [...LIVE_HOLD]),
  );
  return notExists(
    db.select({ id: copyrightHolds.id }).from(copyrightHolds).where(live),
  );
}

/**
 * Whether something other than the hold still keeps a subject from
 * public: an open Review row on it, other than one a report under the bar
 * opened, which hid nothing, or a pending removal request naming
 * it that may hide (`hold_state = 'held'`, whether or not it hid then).
 */
function stillHeld(subjectType: HeldSubjectType, subjectId: SQL): SQL {
  return sql`(exists (select 1 from ${reviewQueue} where ${qualified(reviewQueue, reviewQueue.subjectType)} = ${subjectType} and ${qualified(reviewQueue, reviewQueue.subjectId)} = ${subjectId} and ${qualified(reviewQueue, reviewQueue.status)} in ('pending', 'reviewing') and not ${openedUnderBar()}) or exists (select 1 from ${takedownRequests} where ${qualified(takedownRequests, takedownRequests.subjectType)} = ${subjectType} and ${qualified(takedownRequests, takedownRequests.subjectId)} = ${subjectId} and ${qualified(takedownRequests, takedownRequests.status)} = 'pending' and ${qualified(takedownRequests, takedownRequests.holdState)} = 'held'))`;
}

/**
Whether the batch's claim restored the hold `claim` names.
*/
function restoredHere(claim: SQL) {
  return sql`exists (select 1 from ${copyrightHolds} where ${claim})`;
}

/**
Whether the subject now waits in review, as the guarded give-back leaves it.
*/
const inReview: Record<HeldSubjectType, (subjectId: string) => SQL> = {
  entry: (subjectId) =>
    sql`exists (select 1 from ${outfitEntries} where ${and(eq(outfitEntries.id, subjectId), eq(outfitEntries.moderationStatus, "hidden_pending_review"))})`,
  photo: (subjectId) =>
    sql`exists (select 1 from ${entryPhotos} where ${and(eq(entryPhotos.id, subjectId), eq(entryPhotos.screenStatus, "hidden_pending_review"))})`,
};

/**
The subjects of one type a restore's claim restored, and may give back.
*/
function restoredBy(db: Db, subjectType: HeldSubjectType, claim: SQL) {
  return db
    .select({ id: copyrightHolds.subjectId })
    .from(copyrightHolds)
    .where(and(eq(copyrightHolds.subjectType, subjectType), claim));
}

/**
 * A hold's subject not taken down while held: no `held_take_downs` row
 * names it, or, for a photo, the kit it is on (the hold's `entry_id`).
 * `held_take_downs_subject` keys both.
 */
function notTakenDown(): SQL {
  const row = heldTakeDowns;
  const hold = copyrightHolds;
  return sql`not exists (select 1 from ${row} where (${qualified(row, row.subjectType)} = ${qualified(hold, hold.subjectType)} and ${qualified(row, row.subjectId)} = ${qualified(hold, hold.subjectId)}) or (${qualified(row, row.subjectType)} = 'entry' and ${qualified(row, row.subjectId)} = ${qualified(hold, hold.entryId)}))`;
}

interface NotHeld {
  readonly outcome: "not_held" | "gone";
}

/**
 * What "Case over" answers. `isWaiting`: the case is over, but its delete
 * waits on another hold on the kit (#1604) — never for a restore. An
 * answer that recorded nothing carries none, so a reader asks
 * `isWaiting` alone.
 */
export type CaseOverOutcome =
  | (NotHeld & { readonly isWaiting?: never })
  | { readonly outcome: "recorded"; readonly isWaiting: boolean };

/**
 * A hold the litigation hold still keeps (D-146): hidden, with a court
 * action recorded — the only holds "Case over" acts on.
 */
function heldForCase(holdId: string): SQL | undefined {
  return and(
    eq(copyrightHolds.id, holdId),
    eq(copyrightHolds.status, "hidden"),
    isNotNull(copyrightHolds.courtActionAt),
  );
}

/**
Why a "Case over" did not land: no court action, or no hold to act on.
*/
async function whyNotHeld(db: Db, holdId: string): Promise<NotHeld> {
  const hold = await hiddenHold(db, holdId);
  return { outcome: hold === undefined ? "gone" : "not_held" };
}

/**
 * The Desk's "Case over: restore" (D-146): the court found for the
 * runner, so the material comes back at once, as the sweep's restore
 * would have — claim and give-back in one batch. A restored hold is not
 * a strike. Once only: the claim is guarded, so a request whose claim
 * misses (another restore settled the hold first, a second click among
 * them) writes nothing, gives nothing back, tells nobody, and answers
 * `gone`.
 */
export async function restoreAfterCase(
  db: PrimaryCoreDb,
  actorId: string,
  holdId: string,
  now = nowSeconds(),
): Promise<CaseOverOutcome> {
  const where = heldForCase(holdId);
  const [hold] = await holdsDue(db, where);
  if (hold === undefined) return whyNotHeld(db, holdId);
  const { claim, after } = restoreStatements(db, {
    where,
    holds: [hold],
    settle: { settledAt: now, caseClosedBy: actorId },
  });
  const restored = await runGuarded(db, [
    ...guarded(db, claim, "case-restore"),
    ...after,
  ]);
  return restored.ok
    ? { outcome: "recorded", isWaiting: false }
    : whyNotHeld(db, holdId);
}

export type CaseOverClaim =
  NotHeld | { readonly outcome: "claimed"; readonly hold: ClaimedPurge };

/**
 * The Desk's "Case over: delete" (D-146), its claim: the hold moves to
 * `purging` as the sweep's purge claim does, so `feed` deletes it with
 * the same statements, and a delete whose batch fails is the next
 * sweep's stale purge to take over. A purged hold is a strike.
 */
export async function claimPurgeAfterCase(
  db: Db,
  actorId: string,
  holdId: string,
  now = nowSeconds(),
): Promise<CaseOverClaim> {
  const claimed = await db
    .update(copyrightHolds)
    .set({ status: "purging", settledAt: now, caseClosedBy: actorId })
    .where(heldForCase(holdId))
    .returning({ id: copyrightHolds.id });
  const [hold] = await claimedPurges(db, claimed);
  return hold === undefined
    ? whyNotHeld(db, holdId)
    : { outcome: "claimed", hold };
}

/**
How long a claimed purge may sit before the next sweep takes it over.
*/
const PURGE_LEASE_SECONDS = 60 * 60;

/**
 * The other hold on a purge's kit that keeps its material while it is
 * still hidden (#1604; owner, 2026-12-10): for a kit's hold, a photo's own
 * hold on it; for a photo's, its kit's. Only `hidden`: a hold already
 * purging owes its delete too, so two purges never wait on each other.
 * For the purge's batch, as `failsWhileHeld`'s condition.
 */
export function keptByAnotherHold(
  hold: Pick<ClaimedPurge, "subjectType" | "entryId">,
): SQL | undefined {
  return and(
    eq(copyrightHolds.status, "hidden"),
    eq(copyrightHolds.entryId, hold.entryId),
    ne(copyrightHolds.subjectType, hold.subjectType),
  );
}

/**
 * `keptByAnotherHold`, as a column of the hold's own row: a stale purge
 * still waiting is not taken over, so waiting purges never fill a page.
 */
function notWaiting(): SQL {
  const hold = copyrightHolds;
  return sql`not exists (select 1 from ${copyrightHolds} as "other" where "other"."entry_id" = ${qualified(hold, hold.entryId)} and "other"."status" = 'hidden' and "other"."subject_type" <> ${qualified(hold, hold.subjectType)})`;
}

export interface ClaimedPurge {
  readonly id: string;
  readonly subjectType: HeldSubjectType;
  readonly subjectId: string;
  readonly ownerId: string;
  readonly entryId: string;
  /**
  Who took it down: the purge settles any open review in their name.
  */
  readonly actorId: string;
}

/**
 * The most holds one sweep claims for its purge. The claim is read back
 * by id (`claimedPurges`), and D1 binds at most 100 parameters a
 * statement, so an unbounded claim of more than that would commit and
 * then fail its read, every sweep after it the same way. The rest wait
 * for the next sweep, soonest purge first.
 */
export const COPYRIGHT_PURGE_PAGE = 50;

/**
 * The sweep's purge claim: due holds with no counter-notice, and purges
 * an earlier sweep claimed and did not finish, unless they still wait on
 * another hold (`notWaiting`), soonest purge first. A counter-notice
 * keeps a hold out until its restore, or until the Desk ends the case
 * (D-146). One statement, the page chosen inside it, so two sweeps never
 * claim the same hold; `settled_at` is the claim's moment, which tells a
 * stale one apart.
 */
async function claimDuePurges(
  db: Db,
  now = nowSeconds(),
): Promise<ClaimedPurge[]> {
  const due = and(
    eq(copyrightHolds.status, "hidden"),
    lte(copyrightHolds.purgeAt, now),
    isNull(copyrightHolds.counterNoticeAt),
  );
  const stale = and(
    eq(copyrightHolds.status, "purging"),
    lt(copyrightHolds.settledAt, now - PURGE_LEASE_SECONDS),
    notWaiting(),
  );
  const page = db
    .select({ id: copyrightHolds.id })
    .from(copyrightHolds)
    .where(or(due, stale))
    .orderBy(asc(copyrightHolds.purgeAt))
    .limit(COPYRIGHT_PURGE_PAGE);
  const claimed = await db
    .update(copyrightHolds)
    .set({ status: "purging", settledAt: now })
    .where(inArray(copyrightHolds.id, page))
    .returning({ id: copyrightHolds.id });
  return claimedPurges(db, claimed);
}

function purgeColumns() {
  return {
    id: copyrightHolds.id,
    subjectType: copyrightHolds.subjectType,
    subjectId: copyrightHolds.subjectId,
    ownerId: copyrightHolds.ownerId,
    entryId: copyrightHolds.entryId,
    actorId: moderationActions.actorId,
  };
}

function claimedPurges(
  db: Db,
  claimed: readonly { readonly id: string }[],
): Promise<ClaimedPurge[]> {
  return db
    .select(purgeColumns())
    .from(copyrightHolds)
    .innerJoin(
      moderationActions,
      eq(moderationActions.id, copyrightHolds.moderationActionId),
    )
    .where(
      // in-list-bounded -- the holds one claim took: one, or a page of COPYRIGHT_PURGE_PAGE
      inArray(
        copyrightHolds.id,
        claimed.map((hold) => hold.id),
      ),
    );
}

/**
The claimed purge, done: for the batch that deletes the material.
*/
export function purgedWrite(db: Db, holdId: string, now = nowSeconds()) {
  return db
    .update(copyrightHolds)
    .set({ status: "purged", settledAt: now })
    .where(
      and(eq(copyrightHolds.id, holdId), eq(copyrightHolds.status, "purging")),
    );
}

/**
 * A runner's copyright strikes (`copyright.md` §Repeat infringers), as a
 * column of the hold's own row: every takedown of the owner's that a
 * restore did not undo.
 */
function strikesOf(owner: SQLiteColumn): SQL<number> {
  return sql<number>`(select count(*) from ${copyrightHolds} as "other" where "other"."owner_id" = ${owner} and "other"."status" <> 'restored')`;
}

/**
 * The owner's @handle: null for an owner with no profile, whose hold
 * still lists.
 */
function handleOf(owner: SQLiteColumn): SQL<string | null> {
  return sql<
    string | null
  >`(select ${userProfiles.username} from ${userProfiles} where ${userProfiles.userId} = ${owner})`;
}

/**
The most holds Review lists.
*/
export const COPYRIGHT_HOLD_PAGE = 100;

/**
 * What the Desk holds, soonest purge first: the subject, whose it is and
 * their strikes, the notice it answered, and where its counter-notice
 * stands.
 */
export async function heldCopyrightContent(db: Db) {
  const rows = await db
    .select({
      id: copyrightHolds.id,
      subjectType: copyrightHolds.subjectType,
      subjectId: copyrightHolds.subjectId,
      ownerId: copyrightHolds.ownerId,
      ownerHandle: handleOf(copyrightHolds.ownerId),
      strikes: strikesOf(copyrightHolds.ownerId),
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; heldCopyrightContent reads the hidden holds with the notice that hid them, a join only copyright holds have
      notice: moderationActions.reason,
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; heldCopyrightContent reads the hidden holds with the notice that hid them, a join only copyright holds have
      hiddenAt: copyrightHolds.hiddenAt,
      purgeAt: copyrightHolds.purgeAt,
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; heldCopyrightContent reads the hidden holds with the notice that hid them, a join only copyright holds have
      counterNoticeAt: copyrightHolds.counterNoticeAt,
      restoreAt: copyrightHolds.restoreAt,
      courtActionAt: copyrightHolds.courtActionAt,
    })
    .from(copyrightHolds)
    .innerJoin(
      moderationActions,
      eq(moderationActions.id, copyrightHolds.moderationActionId),
    )
    .where(eq(copyrightHolds.status, "hidden"))
    .orderBy(asc(copyrightHolds.purgeAt), asc(copyrightHolds.id))
    .limit(COPYRIGHT_HOLD_PAGE);
  // No handle reads as absent, as every other Desk owner does.
  return rows.map(({ ownerHandle, ...hold }) => ({
    ...hold,
    ownerHandle: ownerHandle ?? undefined,
  }));
}

export type CopyrightHoldSummary = Awaited<
  ReturnType<typeof heldCopyrightContent>
>[number];
