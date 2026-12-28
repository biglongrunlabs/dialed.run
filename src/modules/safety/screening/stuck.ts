/**
 * A photo still pending screening a day after upload goes to a person
 * (D-157). The `screening-retry` sweep heals most pending photos, but one
 * whose object is missing, or that the classifier will not answer for,
 * would wait forever, seen only by its owner (law 6).
 */
import { and, eq, inArray, lt } from "drizzle-orm";

import { photoScreenings, reviewQueue } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { readInChunks } from "../../../lib/chunked";

import { enqueueForReview } from "../review";
import { photoStillThere, queueSubjectOf, type PhotoScope } from "./screening";

/**
How long a photo may wait on screening before a person is asked: a day.
*/
export const STUCK_AFTER_SECONDS = 24 * 60 * 60;

export interface StuckPhoto {
  scope: PhotoScope;
  photoId: string;
  /**
  Whether storage had no object for it, rather than no answer.
  */
  missing: boolean;
}

/**
 * Whether a photo uploaded at `uploadedAt` has waited the day out by
 * `now`. At exactly a day it has. A photo whose upload time cannot be read
 * (a key this app did not mint) is taken as old: the cost of asking a
 * person too early is one look, and of never asking, a photo that waits
 * forever.
 */
export function isStuck(uploadedAt: number | undefined, now: number): boolean {
  return (uploadedAt ?? 0) <= now - STUCK_AFTER_SECONDS;
}

/**
 * Puts stuck photos in front of a person, in one batch, and returns those
 * this firing opened.
 *
 * Idempotent in SQL, since the sweep re-runs every hour (laws 1, 2): the
 * queue upserts on `UNIQUE(subject_type, subject_id)`, and `reopenOnlyIf`
 * leaves two kinds of row alone:
 *
 * - an open one: its `resolved_at` is NULL, and `lt` on NULL is not true;
 * - one settled within the day, so the sweep does not undo a decision just
 *   made. A photo still pending comes back once a day, not every hour.
 */
export async function escalateStuck(
  stuck: readonly StuckPhoto[],
  now: number,
): Promise<StuckPhoto[]> {
  const database = coreDb();
  const held = await heldFlagsAmong(stuck);
  const [first, ...rest] = stuck.map((photo) =>
    enqueueForReview(
      database,
      {
        subjectType: queueSubjectOf[photo.scope],
        subjectId: photo.photoId,
        source: sourceOf(photo, held),
      },
      {
        reopenOnlyIf: lt(reviewQueue.resolvedAt, now - STUCK_AFTER_SECONDS),
        // Still there and still waiting, read when the batch runs (design
        // 278): the list was read before a pass that can take minutes.
        onlyIf: photoStillThere(photo, { whilePending: true }),
      },
    ).returning({ subjectId: reviewQueue.subjectId }),
  );
  if (first === undefined) return [];
  const written = await database.batch([first, ...rest]);
  const opened = new Set(written.flat().map((row) => row.subjectId));
  return stuck.filter((photo) => opened.has(photo.photoId));
}

/**
 * Why a stuck photo is in Review. The classifier's, when it flagged the
 * photo and the breaker held the flag back (design 164): "the classifier
 * has not answered for it" would be false. An Approve on either row
 * publishes the photo.
 */
function sourceOf(
  photo: StuckPhoto,
  held: ReadonlySet<string>,
): "missing_file" | "classifier" | "unscreened" {
  if (photo.missing) return "missing_file";
  return held.has(photo.photoId) ? "classifier" : "unscreened";
}

async function heldFlagsAmong(
  stuck: readonly StuckPhoto[],
): Promise<ReadonlySet<string>> {
  const ids = stuck.map((photo) => photo.photoId);
  const rows = await readInChunks(ids, async (chunk) =>
    coreDb()
      .selectDistinct({ photoId: photoScreenings.photoId })
      .from(photoScreenings)
      .where(
        and(
          eq(photoScreenings.decision, "held_back"),
          // Both scopes, named because `photo_screenings_photo` leads with
          // the scope: without it the hourly sweep walks every screening.
          inArray(
            photoScreenings.photoScope,
            photoScreenings.photoScope.enumValues,
          ),
          inArray(photoScreenings.photoId, chunk),
        ),
      ),
  );
  return new Set(rows.map((row) => row.photoId));
}
