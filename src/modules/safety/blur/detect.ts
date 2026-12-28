/**
 * Face detection in the browser, so the unblurred frame never leaves the
 * device (W3).
 *
 * Three rungs, in order:
 *
 * - a detector the caller passed in, which is what tests use;
 * - the browser's own Shape Detection API: free, no download;
 * - MediaPipe behind a dynamic `import()`: about 15 MB of WASM, fetched for
 *   the first photo with blur on (`loadModelDetector`).
 *
 * When none works the answer is `unavailable`, and tap-to-blur still works.
 */
import { z } from "zod";

import type { DetectionAnswer, Region } from "./regions";

declare global {
  /**
   * The Shape Detection API's face detector, which lib.dom does not
   * declare (it ships in some Chromium builds only). Declared the way
   * lib.dom declares the rest of the browser, and only as far as this
   * file calls it: what `detect` resolves to is still `unknown` and
   * parsed below.
   */
  var FaceDetector:
    | (new (options?: { fastMode?: boolean }) => {
        detect: (source: ImageBitmap) => Promise<unknown>;
      })
    | undefined;
}

/**
 * `unavailable` is not the same as finding nothing, and the copy keeps the two
 * apart. The shape lives in `./regions`, next to the mapping that reads it.
 */
export type DetectionOutcome = DetectionAnswer;

/**
 * The shape a model-backed detector must present. Whatever ships behind
 * `loadModelDetector` implements this and nothing else changes.
 */
export type Detector = (source: ImageBitmap) => Promise<readonly Region[]>;

/**
 * The browser's own Shape Detection API, where it exists: free, with no
 * download, but only in Chromium on some platforms, never Safari or Firefox.
 */
function nativeDetector(): Detector | undefined {
  const Construct = globalThis.FaceDetector;
  // `typeof`, not `=== undefined`: a page can set the global to anything.
  if (typeof Construct !== "function") return undefined;

  return async (source) => {
    // Constructed per call rather than at module scope: CLAUDE.md's
    // client-bundle rule is that a module-scope construction is a side
    // effect rollup must keep, and this file is reachable from a route.
    const detector = new Construct({ fastMode: true });
    return boxesFrom(await detector.detect(source));
  };
}

/**
 * The one load of the model. A holder object, because lint rejects assigning
 * to a module-level `let` from inside a function.
 */
const detectorMemo: { current?: Promise<Detector> } = {};

/**
 * Loads MediaPipe's face detector, behind a dynamic `import()` so none of it
 * enters the client entry chunk.
 *
 * The WASM is 14.7 MB raw, 4.2 MB gzip, 2.9 MB brotli
 * (`@mediapipe/tasks-vision` 1.2.3), plus a 224 KB model. Someone who turned
 * blur off never pays it (`shouldBlurFaces`).
 *
 * Both files come from our own origin: fetching the model from Google as a
 * runner picks a photo would leak that they did.
 *
 * Memoised, a failure too: a browser that could not load it for one photo
 * should not retry on each. Exported for the browser tests.
 */
export function loadModelDetector(): Promise<Detector> {
  detectorMemo.current ??= buildModelDetector();
  return detectorMemo.current;
}

/**
 * Where the WASM runtime and the model are served from. Tests pin both,
 * because a wrong path fails silently: the detector never loads, and the copy
 * only says it could not check.
 */
export const WASM_PATH = "/mediapipe/wasm";
export const MODEL_PATH = "/mediapipe/blaze_face_short_range.tflite";

/**
 * MediaPipe's detections as this app's regions, split out so the mapping is
 * tested without loading the model.
 *
 * A detection without a box is dropped, not defaulted: a zero region blurs
 * nothing while the copy claims a face was covered.
 */
export function regionsFromDetections(
  detections: readonly {
    boundingBox?:
      | { originX: number; originY: number; width: number; height: number }
      | undefined;
  }[],
): readonly Region[] {
  return detections.flatMap((detection) => {
    const box = detection.boundingBox;
    return box === undefined
      ? []
      : {
          x: box.originX,
          y: box.originY,
          width: box.width,
          height: box.height,
        };
  });
}

/**
 * Rejects when the model will not load: `detectFaces` catches it and answers
 * `unavailable` (law 5), so there is no `try` here.
 */
async function buildModelDetector(): Promise<Detector> {
  const vision = await import("@mediapipe/tasks-vision");
  const files = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
  // No `runningMode`: MediaPipe's default is IMAGE, which `detect()` below
  // needs, and VIDEO would make it throw.
  const detector = await vision.FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL_PATH },
  });
  return (source) =>
    Promise.resolve(regionsFromDetections(detector.detect(source).detections));
}

/**
 * Finds faces, or says it could not look.
 *
 * Never throws. A detector that fails is indistinguishable, to a runner,
 * from one that is not there — and both should leave them with a working
 * tap-to-blur and honest copy rather than an error about a feature they
 * did not ask for (law 5, on the client).
 */
export async function detectFaces(
  source: ImageBitmap,
  detector?: Detector,
): Promise<DetectionOutcome> {
  try {
    // Inside the try: failing to load the model and failing to run it are one
    // answer, and this function never throws.
    const detect = detector ?? nativeDetector() ?? (await loadModelDetector());
    return { status: "ran", faces: await detect(source) };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * The most a box's corner or side is read as, in pixels: past the side of
 * any image a browser decodes, so a box beyond it is on no photo.
 */
export const PIXELS_MAX = 1_000_000;

/**
 * A size that blurs something. `z.number()` refuses a string however
 * numeric it looks: `"5" > 0` is `true`, so a check by comparison alone
 * would have taken a width reported as text and used it as a number.
 */
const extent = z.number().positive().lte(PIXELS_MAX);

const detectedFaceSchema = z.object({
  boundingBox: z.object({
    x: z.number().lte(PIXELS_MAX),
    y: z.number().lte(PIXELS_MAX),
    width: extent,
    height: extent,
  }),
});

/**
 * Reads boxes out of whatever the detector returned.
 *
 * Parsed rather than cast: this crosses out of a browser API we do not
 * control, and a shape change should cost us a detection rather than a
 * crash inside a photo upload.
 */
function boxesFrom(result: unknown): readonly Region[] {
  if (!Array.isArray(result)) return [];
  return result.flatMap((entry: unknown) => {
    const parsed = detectedFaceSchema.safeParse(entry);
    return parsed.success ? [parsed.data.boundingBox] : [];
  });
}
