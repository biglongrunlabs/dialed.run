/**
 * The `screening-retry` sweep: re-drive photos still marked `pending`.
 *
 * This is the reconciliation half of law 8c. R2 holds the bytes and D1 the
 * verdict, with nothing transactional across the two, so the photo's own
 * `pending` status is the durable "not finished" marker and this re-runs
 * anything wearing it. That includes every photo uploaded while
 * `OPENAI_API_KEY` was unset, a batch a firing.
 *
 * A photo still pending a day after upload goes to the Desk (D-157,
 * `stuck.ts`).
 */
import { counted } from "../../../lib/counted";
import { env } from "../../../env";
import { nowSeconds } from "../../../lib/now";

import { Uncounted } from "../../ops/limits";
import { captureException } from "../../ops/sentry";

import type { Classify, Report } from "./screening";
import type { ScreenOutcome } from "./screening";
import {
  deferOnFailure,
  pendingEntryPhotos,
  pendingGarmentPhotos,
  queueSubjectOf,
  screenPhoto,
  type PendingPhoto,
} from "./screening";
import { escalateStuck, isStuck, type StuckPhoto } from "./stuck";

export interface RetryReport {
  considered: number;
  passed: number;
  flagged: number;
  /**
   * Flags the classifier breaker held back (design 164): still pending, so
   * seen by their owners only, and screened again next firing.
   */
  heldBack: number;
  /** Still pending afterwards — the classifier declined or the bytes were
   * unreadable. Not an error: the next firing tries again. */
  deferred: number;
  /**
   * Of the photos still pending, held back or deferred, the ones a day old
   * or more that this firing put in front of a person (D-157) — rows it
   * opened, not rows it found already open.
   */
  escalated: number;
}

/**
 * Screens one bounded batch of pending photos, and sends those still pending
 * a day after upload to the Desk.
 *
 * **A photo whose storage read or database write fails does not stop the
 * sweep**: it is reported and counted `deferred` (#1190). One whose storage
 * read threw is not sent to the Desk by that firing, because the throw says
 * nothing about whether the file is there, and a Review row has to say
 * which. A read before the loop, or the escalation after it, can still
 * throw.
 */
export async function retryPendingScreenings(
  classify: Classify | undefined,
  anomalies: string[],
  now: number = nowSeconds(),
  report: Report = captureException,
): Promise<RetryReport> {
  const pending = [
    ...(await pendingEntryPhotos()),
    ...(await pendingGarmentPhotos()),
  ];

  const tally: RetryReport = {
    considered: pending.length,
    passed: 0,
    flagged: 0,
    heldBack: 0,
    deferred: 0,
    escalated: 0,
  };

  if (classify === undefined && pending.length > 0) {
    // No key configured, so every pending photo stays pending. Said once,
    // not once per photo.
    anomalies.push(
      `${counted(pending.length, "photo awaits", "photos await")} screening; OPENAI_API_KEY is not set`,
    );
  }

  const unfinished: (StuckPhoto & {
    uploadedAt: number | undefined;
    failed: boolean;
  })[] = [];
  for (const photo of pending) {
    // Each photo's own catch, for its storage read: one that throws costs
    // nobody else this firing, nor the escalation below. `screenPhoto`
    // catches its own writes the same way.
    const outcome = await deferOnFailure(
      photo,
      () => screenOne(photo, classify, report),
      report,
      "failed",
    );
    // A lookup, so the compiler asks for every outcome and none falls into
    // an `else`.
    tally[countedAs[outcome]] += 1;
    const missing = missingWhen[outcome];
    if (missing !== undefined) {
      unfinished.push({
        scope: photo.scope,
        photoId: photo.photoId,
        missing,
        uploadedAt: photo.uploadedAt,
        failed: outcome === "failed",
      });
    }
  }

  // With no key the line above already says why; naming every photo it
  // holds back would bury the digest in the backlog of a setting.
  if (classify !== undefined && unfinished.length > 0) {
    anomalies.push(
      `${String(unfinished.length)} of ${String(tally.considered)} photos still pending after a screening sweep: ${namesOf(unfinished)}`,
    );
  }

  const escalated = await escalateStuck(
    unfinished.filter(
      (photo) => !photo.failed && isStuck(photo.uploadedAt, now),
    ),
    now,
  );
  tally.escalated = escalated.length;
  if (escalated.length > 0) {
    anomalies.push(
      `${counted(escalated.length, "photo", "photos")} still pending a day after upload went to the Desk: ${namesOf(escalated)}`,
    );
  }
  return tally;
}

/**
 * Which photos a line is about, as an operator can look them up: the queue
 * subject and its id, and `(missing)` where storage had no object (law 7:
 * ids only — never a storage key, which names a runner, nor any bytes).
 */
function namesOf(photos: readonly StuckPhoto[]): string {
  return photos
    .map(
      (photo) =>
        `${queueSubjectOf[photo.scope]} ${photo.photoId}${photo.missing ? " (missing)" : ""}`,
    )
    .join(", ");
}

/**
 * What one attempt came to: a screening outcome, `missing` when storage
 * had no object to screen — the one that never heals by retrying — or
 * `failed` when the attempt threw, and nothing is known of the file.
 */
type Attempt = ScreenOutcome | "missing" | "failed";

const countedAs = {
  pass: "passed",
  // The photo is live, so it counts as a pass; its review queue row is what
  // an operator sees.
  review: "passed",
  flagged: "flagged",
  held_back: "heldBack",
  deferred: "deferred",
  missing: "deferred",
  failed: "deferred",
} as const satisfies Record<Attempt, keyof RetryReport>;

/**
 * Whether an outcome leaves the photo pending, and if so whether its file
 * was missing; nothing for a photo that now has a verdict.
 */
const missingWhen: Record<Attempt, boolean | undefined> = {
  pass: undefined,
  review: undefined,
  flagged: undefined,
  // Held by the breaker (design 164): still pending, its file is there.
  held_back: false,
  deferred: false,
  missing: true,
  // Not known: `escalateStuck` is not asked about it this firing.
  failed: false,
};

/**
 * Fetches the bytes and screens one photo.
 *
 * A missing R2 object is `missing` rather than a throw or a verdict: the
 * object may yet arrive, so the sweep keeps trying, and after a day the Desk
 * is told the file is missing (D-157).
 *
 * The object is fetched even with no classifier, because whether it is there
 * is still worth knowing.
 */
async function screenOne(
  photo: PendingPhoto,
  classify: Classify | undefined,
  report: Report,
): Promise<Attempt> {
  const object = await env.MEDIA.get(photo.objectKey);
  if (!object) return "missing";
  const bytes = new Uint8Array(await object.arrayBuffer());
  return screenPhoto(
    {
      scope: photo.scope,
      photoId: photo.photoId,
      photoKey: photo.photoKey,
      bytes,
      contentType: contentTypeOf(object),
    },
    new Uncounted("cron"),
    classify,
    undefined,
    report,
  );
}

/**
 * The content type R2 stored, or jpeg: the runtime types `httpMetadata` as
 * optional, and a classifier asked about "undefined" rejects the request
 * outright.
 */
export function contentTypeOf(object: {
  httpMetadata?: { contentType?: string };
}): string {
  return object.httpMetadata?.contentType ?? "image/jpeg";
}
