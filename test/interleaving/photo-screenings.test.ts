/**
 * Every function that writes `photo_screenings`, run in every gap of every
 * other (#1595, design 502). `screeningDeletes` is one statement that every
 * delete of a photo carries; the runner's three presses stand for it here.
 */
import { vi } from "vitest";

import {
  entryPhotos,
  notifications,
  outfitEntries,
  photoScreenings,
  reviewQueue,
  runConditions,
  runs,
  wardrobeItems,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import { newUlid } from "../../src/lib/ids";
import { removeItemPhoto } from "../../src/modules/closet/photos";
import { garmentOriginalKey } from "../../src/lib/garment-photo-key";
import {
  deleteEntryPhoto,
  retractEntry,
} from "../../src/modules/feed/entries/retract";
import {
  retryPendingScreenings,
  type Classify,
} from "../../src/modules/safety/screening";
import {
  imageCategories,
  type CategoryScores,
} from "../../src/modules/safety/screening/classifier/moderation";
import { makeEntry, makeItem, makeRun } from "../feed/helpers";
import { noPurge } from "../purge-spy";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  gatesOf,
  leftIn,
  named,
  NOW,
  onlyRunner,
  purge,
  request,
  rethrow,
} from "./world";

const DELETES = "safety/screening/screening.ts screeningDeletes";

interface World {
  readonly sessionId: string;
  readonly entryId: string;
  readonly photoId: string;
  readonly itemId: string;
  readonly photoKey: string;
  readonly names: Readonly<Record<string, string>>;
}

/**
 * The hourly sweep, which screens whatever still waits: an upload's own
 * screening left to it. `sexual` is what the classifier says of each photo.
 */
async function sweep(sexual = 0.99): Promise<void> {
  const none = Object.fromEntries(
    imageCategories.map((category) => [category, 0]),
  ) as CategoryScores;
  const classify: Classify = () =>
    Promise.resolve({ flagged: sexual > 0, scores: { ...none, sexual } });
  await retryPendingScreenings(classify, [], undefined, rethrow);
}

const SWEEP = "the hourly sweep flags what waits";
const PURGE = "the purge";

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: SWEEP,
    sites: ["safety/screening/screening.ts screeningInsert"],
    prepare: () => Promise.resolve(() => sweep()),
  },
  {
    name: "the runner deletes the kit's photo",
    sites: [DELETES],
    prepare: ({ sessionId, photoId }) =>
      Promise.resolve(async () =>
        deleteEntryPhoto(
          db,
          await gatesOf(sessionId).requireUserId(),
          photoId,
          rethrow,
          noPurge,
        ),
      ),
  },
  {
    name: "the runner deletes the kit",
    sites: [DELETES],
    prepare: ({ sessionId, entryId }) =>
      Promise.resolve(async () =>
        retractEntry(
          db,
          await gatesOf(sessionId).requireUserId(),
          entryId,
          rethrow,
          noPurge,
        ),
      ),
  },
  {
    name: "the runner takes the garment's photo off",
    sites: [DELETES],
    prepare: ({ sessionId, itemId, photoKey }) =>
      Promise.resolve(async () =>
        removeItemPhoto(
          db,
          await gatesOf(sessionId).requireUserId(),
          itemId,
          rethrow,
          photoKey,
        ),
      ),
  },
  {
    name: PURGE,
    sites: ["account/purge/purge.ts forgetWhatNamesTheirs", DELETES],
    prepare: () => Promise.resolve(purge),
  },
];

type Start = "waiting" | "flagged" | "waiting, and leaving";

const STARTS: readonly Start[] = ["waiting", "flagged", "waiting, and leaving"];

const JPEG = { httpMetadata: { contentType: "image/jpeg" } };

async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    photoScreenings,
    reviewQueue,
    entryPhotos,
    outfitEntries,
    runConditions,
    runs,
    wardrobeItems,
  ]);
  const runId = await makeRun({ userId });
  const entryId = await makeEntry({ userId, runId });
  const itemId = await makeItem({ userId });
  const photoId = newUlid();
  const kitKey = `entries/${userId}/${entryId}/${photoId}`;
  const photoKey = `items/${userId}/${itemId}/${newUlid()}`;
  await db
    .insert(entryPhotos)
    .values({ id: photoId, entryId, photoKey: kitKey, position: 0 });
  const bytes = new Uint8Array([1, 2, 3]);
  await env.MEDIA.put(kitKey, bytes, JPEG);
  await env.MEDIA.put(garmentOriginalKey(photoKey), bytes, JPEG);
  // Leaving, only the garment's photo waits: the sweep takes photos one at
  // a time, and what it does to one is what is asked about here.
  const isLeaving = start === "waiting, and leaving";
  if (isLeaving) await sweep(0);
  await db.update(wardrobeItems).set({ photoKey, visibility: "pending" });
  if (start === "flagged") await sweep();
  else if (isLeaving) await request(sessionId);
  vi.setSystemTime(NOW * 1000);
  return {
    sessionId,
    entryId,
    photoId,
    itemId,
    photoKey,
    names: {
      RUNNER: userId,
      RUN: runId,
      ENTRY: entryId,
      GARMENT: itemId,
      PHOTO: photoId,
    },
  };
}

/**
 * What is left of the photos, and of what was said about them. When a row
 * was written is no difference between two orders. Nor is a second copy of
 * one answer: `photo_screenings` keeps what the classifier said each time
 * it was asked, and two asked at once are told the same.
 */
async function stateOf({ names }: World): Promise<string> {
  const [answers, reviews, told] = await db.batch([
    db
      .selectDistinct({
        scope: photoScreenings.photoScope,
        photoId: photoScreenings.photoId,
        decision: photoScreenings.decision,
      })
      .from(photoScreenings)
      .orderBy(photoScreenings.photoScope),
    db
      .select({
        subjectType: reviewQueue.subjectType,
        subjectId: reviewQueue.subjectId,
        source: reviewQueue.source,
        status: reviewQueue.status,
        resolvedBy: reviewQueue.resolvedBy,
      })
      .from(reviewQueue)
      .orderBy(reviewQueue.subjectType),
    db
      .select({ kind: notifications.kind, of: notifications.subjectId })
      .from(notifications)
      .orderBy(notifications.subjectId),
  ]);
  return [
    named(JSON.stringify({ answers, reviews, told }, undefined, 1), names),
    await leftIn([entryPhotos, outfitEntries, wardrobeItems], names),
  ].join("\n--\n");
}

describeWriters("photoScreenings", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf,
  rows: () => db.select().from(photoScreenings),
  // The purge starts at 12:00 and the sweep at a quarter past each hour, in
  // firings that end within fifteen minutes. Were they to meet, the sweep's
  // review of a photo would outlive the account.
  apart: [[SWEEP, PURGE]],
});
