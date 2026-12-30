import { asc } from "drizzle-orm";
import { vi } from "vitest";

import {
  copyrightHolds,
  entryPhotos,
  heldTakeDowns,
  moderationActions,
  notifications,
  outfitEntries,
  removedFingerprints,
  reports,
  reviewQueue,
  runConditions,
  runs,
  takedownRequests,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import { isoDayOf } from "../../src/lib/contracts/age";
import {
  entryPhotoKeyFor,
  entryPhotoPrefix,
} from "../../src/lib/entry-photo-key";
import { newUlid } from "../../src/lib/ids";
import {
  moderateContent,
  sweepCopyrightHolds,
} from "../../src/modules/feed/moderation/moderation";
import { recordCounterNotice } from "../../src/modules/safety/takedowns/copyright-holds";
import { makeEntry, makeRun } from "../feed/helpers";
import { noPurge } from "../purge-spy";
import { storedByAPress } from "../stored-by-a-press";
import type { RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  emailsToSend,
  leftIn,
  named,
  NOW,
  onlyRunner,
  rethrow,
} from "./world";

/**
 * What the registries of `copyright_holds` and `held_take_downs` share: a
 * runner's kit with a photo, a copyright takedown of either, the daily
 * sweep, and everything a hold's end may leave.
 */
export const DESK = "operator";
export const HOLDS = "safety/takedowns/copyright-holds.ts";
export const DAY = 24 * 60 * 60;
export const SWEEP = "the daily sweep";

export interface HeldKit {
  readonly userId: string;
  readonly sessionId: string;
  readonly entryId: string;
  readonly photoId: string;
  readonly names: Readonly<Record<string, string>>;
}

/**
 * A runner's shared kit with one screened photo and its file, in a
 * database with no hold, report or request.
 */
export async function onlyKit(): Promise<HeldKit> {
  const { userId, sessionId } = await onlyRunner([
    copyrightHolds,
    heldTakeDowns,
    removedFingerprints,
    takedownRequests,
    reports,
    reviewQueue,
    entryPhotos,
    outfitEntries,
    runConditions,
    runs,
  ]);
  const runId = await makeRun({ userId });
  const entryId = await makeEntry({ userId, runId, createdAt: EARLIER });
  const photoId = newUlid();
  const photoKey = entryPhotoKeyFor(userId, entryId, photoId);
  await env.MEDIA.put(photoKey, new Uint8Array([1, 2, 3]), {
    httpMetadata: { contentType: "image/jpeg" },
  });
  await db.insert(entryPhotos).values({
    id: photoId,
    entryId,
    photoKey,
    position: 0,
    screenStatus: "pass",
  });
  await storedByAPress(userId, "entry_photo", photoKey);
  return {
    userId,
    sessionId,
    entryId,
    photoId,
    names: { RUNNER: userId, RUN: runId, ENTRY: entryId, PHOTO: photoId },
  };
}

/**
The Desk's "Take down" for a copyright notice, as `takedownAction` has it.
*/
export function copyrightTakedown(
  subjectType: "entry" | "photo",
  subjectId: string,
): Promise<unknown> {
  return moderateContent(
    db,
    {
      actorId: DESK,
      action: "takedown",
      subjectType,
      subjectId,
      reason: "copyright",
      notice: "Acme Photo Co, ref 7",
      actionId: newUlid(),
    },
    rethrow,
    noPurge,
  );
}

/**
 * A copyright takedown made at `at`, and its hold's id. The clock is left
 * at `EARLIER`.
 */
export async function heldSince(
  at: number,
  subjectType: "entry" | "photo",
  subjectId: string,
): Promise<string> {
  vi.setSystemTime(at * 1000);
  await copyrightTakedown(subjectType, subjectId);
  vi.setSystemTime(EARLIER * 1000);
  const [hold] = await db.select().from(copyrightHolds);
  if (hold === undefined) throw new Error("the takedown opened no hold");
  return hold.id;
}

/**
A counter-notice that arrived on `at`'s day.
*/
export function counterNoticed(holdId: string, at: number): Promise<unknown> {
  return recordCounterNotice(db, DESK, holdId, isoDayOf(at));
}

/**
 * A hide and its counter-notice, long enough ago that the restore is due
 * and the 30 days are not up.
 */
export const HIDDEN_BEFORE_RESTORE = NOW - 22 * DAY;
export const COUNTERED_BEFORE_RESTORE = NOW - 20 * DAY;

export function sweep(): Promise<void> {
  return sweepCopyrightHolds(db, undefined, rethrow);
}

/**
A press that needs nothing its page did not name: what a Desk press asks
first is only who is signed in, which no writer here changes.
*/
export function pressed<World>(
  act: (world: World) => Promise<unknown>,
): RegisteredWriter<World>["prepare"] {
  return (world) => Promise.resolve(() => act(world));
}

/**
 * The take-downs whose subject is still there. One whose subject is gone
 * says nothing, and the next sweep forgets it.
 */
async function takeDownsLeft(names: HeldKit["names"]): Promise<string> {
  const [rows, kits, photos] = await db.batch([
    db.select().from(heldTakeDowns),
    db.select({ id: outfitEntries.id }).from(outfitEntries),
    db.select({ id: entryPhotos.id }).from(entryPhotos),
  ]);
  const there = new Set([...kits, ...photos].map(({ id }) => id));
  return rows
    .filter(({ subjectId }) => there.has(subjectId))
    .map((row) => named(JSON.stringify(row), names))
    .toSorted((a, b) => a.localeCompare(b))
    .join("\n");
}

/**
 * Everything a hold's end may leave: the holds and take-downs, the kit and
 * its photo with the photo's file, what waits in Review, the record of who
 * did what, and what the runner is told.
 */
export async function heldLeft({ userId, entryId, names }: HeldKit) {
  const { objects } = await env.MEDIA.list({
    prefix: entryPhotoPrefix(userId, entryId),
  });
  const actions = await db
    .select({
      action: moderationActions.action,
      of: moderationActions.subjectType,
    })
    .from(moderationActions)
    .orderBy(asc(moderationActions.action), asc(moderationActions.subjectType));
  return [
    await leftIn(
      [copyrightHolds, outfitEntries, entryPhotos, reviewQueue, notifications],
      names,
    ),
    await takeDownsLeft(names),
    named(
      JSON.stringify({
        files: objects.length,
        actions,
        emails: await emailsToSend(),
      }),
      names,
    ),
  ].join("\n--\n");
}
