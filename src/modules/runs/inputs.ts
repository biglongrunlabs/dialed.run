/**
 * Every trust boundary this module's server functions sit behind (R-41).
 *
 * `functions.ts` imports TanStack Start, which makes it unimportable in
 * the workers pool and so unreachable by mutation testing. A zod schema is
 * a decision about what the outside world is allowed to send, so it lives
 * here, next door, where a test can reach it — and `functions.ts` stays
 * glue that imports, wires and delegates.
 */
import { z } from "zod";

import { manualSkySchema, runDraftSchema } from "../../lib/contracts";
import { rowIdSchema, ulidSchema } from "../../lib/ids";
import { nowSeconds } from "../../lib/now";
import { seenTimeSchema } from "../../lib/seen-revision";
import { celsius, textUpTo } from "../../lib/sized";
import { SET_CONDITION_BANDS } from "./run-conditions";
import { RUNS_LISTED } from "./run-months";
import { ImportUploadError, MAX_IMPORT_BYTES } from "./upload-limits";
import { filePartFrom } from "../../lib/file-part";
import type { FilePartProblem } from "../../lib/file-part";

/**
 * How far past the clock a typed start may be: a day, so a runner whose
 * device clock runs ahead is not refused (SA-M31, owner 2026-11-15).
 */
export const MAX_START_AHEAD_SECONDS = 86_400;

/**
 * A start a runner typed or moved: a run's start, and not in the future.
 * The clock is read on each parse, in the form and again on the server.
 */
function typedStart() {
  return runDraftSchema().shape.startedAt.refine(
    (startedAt) => startedAt <= nowSeconds() + MAX_START_AHEAD_SECONDS,
    "Pick a start that isn't in the future.",
  );
}

// A manual run has no file to read moving time or a climb from (D-111), so
// the form may not send either: what the runner types is distance and time.
export function manualRunInput() {
  return runDraftSchema().omit({ movingS: true, elevationGainM: true }).extend({
    startedAt: typedStart(),
    // Minted once when the form mounts, and resent on every retry of that
    // submission (law 8b).
    idempotencyKey: ulidSchema,
  });
}

/**
 * The day a Strava reminder arrived, never anything from the activity.
 * Anything that is not a day is no day.
 */
export const newRunSearch = z
  .object({ date: z.iso.date().optional() })
  .catch({});

export type NewRunSearch = z.infer<typeof newRunSearch>;

export const importIdInput = z.object({ importId: rowIdSchema });

/**
One tap on IMPORT › (G3): which Garmin activity, and the tap's own key, so
a replayed tap starts nothing new (law 8b). Garmin's activity ids are
decimal numbers; the id goes into a URL path, so nothing else is accepted.
*/
const ACTIVITY_ID_MAX = 20;

export const garminImportInput = z.object({
  activityId: textUpTo(ACTIVITY_ID_MAX).regex(/^\d{1,20}$/u),
  idempotencyKey: ulidSchema,
});

export const runIdInput = z.object({ runId: rowIdSchema });

/**
 * R2b's pick: one of the bands it offers, never a typed number (round 22).
 * Anything else is refused, so the server stores only what the sheet can
 * show.
 */
export const conditionsBandInput = z.object({
  runId: ulidSchema,
  bandFloorC: celsius().refine((floor) => SET_CONDITION_BANDS.includes(floor), {
    error: "Pick one of the ranges.",
  }),
  sky: manualSkySchema,
});

/**
 * A1's time correction. The date is fixed, and the service checks it, in the
 * zone the card read the time in.
 */
export function retimeRunInput() {
  return z.object({
    runId: ulidSchema,
    // The new start, absolute, so a retry is the same request rather than a
    // second move. How far it may be from the old one is the service's rule,
    // because only the service knows the old one.
    startedAt: typedStart(),
    // The start the card showed, which the move is held to (#1832): a late
    // duplicate, after the runner corrected it again, is refused.
    shownStartedAt: seenTimeSchema,
  });
}

/**
 * T3's Disconnect (#1408): when the connection the page showed was made,
 * or null for one made before that was kept. A reconnect makes a new one,
 * which a late Disconnect leaves.
 */
export const disconnectStravaInput = z.object({
  connectedAt: seenTimeSchema.nullable(),
});

/**
 * Each of Strava's callback values, bounded (SA-M17): a code, a state
 * nonce or an error name is a few dozen characters.
 */
const CALLBACK_VALUE_MAX = 1024;

/**
 * The callback's *search params*.
 *
 * `validateSearch` runs before anything else and throws if it refuses, so
 * a redirect carrying `?code=` with nothing after it would blow up the
 * route rather than reach `stravaCallbackOutcome`, whose whole job is to
 * answer "no" politely. `stravaCallbackInput`, which the server function
 * validates with, lets an empty one through for the same reason (#2248).
 * A value longer than any of Strava's is refused by both.
 */
export const stravaCallbackSearch = z.object({
  code: textUpTo(CALLBACK_VALUE_MAX).optional(),
  state: textUpTo(CALLBACK_VALUE_MAX).optional(),
  error: textUpTo(CALLBACK_VALUE_MAX).optional(),
});

export const stravaCallbackInput = z.object({
  code: z.string().max(CALLBACK_VALUE_MAX).optional(),
  state: z.string().max(CALLBACK_VALUE_MAX).optional(),
  error: z.string().max(CALLBACK_VALUE_MAX).optional(),
});

const IMPORT_REFUSALS: Readonly<Record<FilePartProblem, string>> = {
  "not-form-data": "Expected multipart form data.",
  missing: "No file was attached.",
  "too-large": "That file is larger than 25 MB.",
};

/**
 * The file out of a multipart import upload, and the key that makes a retry
 * the same upload (law 8b). The size check here is the early exit, against
 * the declared size, before the bytes are copied out of the form;
 * `startImport` checks the bytes it is handed.
 */
export function importUploadFrom(input: unknown): {
  file: File;
  idempotencyKey: string;
} {
  const part = filePartFrom(input, "file", MAX_IMPORT_BYTES);
  if (!part.ok) throw new ImportUploadError(IMPORT_REFUSALS[part.problem]);
  const fields = importUploadFields.parse({
    idempotencyKey: part.form.get("idempotencyKey") ?? undefined,
  });
  return { file: part.file, ...fields };
}

/**
An upload's fields beside its file: the press's key (law 8b).
*/
export const importUploadFields = z.object({ idempotencyKey: ulidSchema });

/**
 * How many the runs list shows, in its search. A value outside the bounds
 * reads as the first page.
 */
export const runListSearch = z.object({
  show: z.coerce
    .number()
    .int()
    .min(RUNS_LISTED)
    .max(RUNS_LISTED * 20)
    .optional()
    .catch(undefined),
});
export type RunListSearch = z.infer<typeof runListSearch>;

export function runListDeps(search: RunListSearch): { show: number } {
  return { show: search.show ?? RUNS_LISTED };
}

export const runListInput = z.object({
  show: z
    .number()
    .int()
    .min(RUNS_LISTED)
    .max(RUNS_LISTED * 20),
});
