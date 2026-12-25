/**
 * The geometry half of W3 — pure, so it can be tested without a canvas.
 *
 * Everything here is arithmetic on boxes. The drawing lives in
 * `./paint.ts` and the detector in `./detect.ts`, because those need a DOM
 * and a model respectively and this needs neither.
 */

/**
A rectangle in image pixels, origin top-left.
*/
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a region came from. The copy differs — "we blurred 1 face" is a
 * claim about detection, and a runner's own tap is not — and so does what
 * happens when the detector is re-run.
 */
export type RegionSource = "detected" | "tapped";

export interface BlurRegion extends Region {
  source: RegionSource;
}

/**
 * Grows a detected box so the blur covers more than the crop the detector
 * returned.
 *
 * Detectors return a tight box around facial landmarks. Blurring exactly
 * that leaves hairline, ears and jaw legible, which is the difference
 * between a blurred face and a recognisable person with a smudged nose.
 * 35% is chosen to cover the head rather than the face; it is a visual
 * judgement, not a measured one, and it is written down here rather than
 * inlined so it can be changed in one place.
 */
export const DETECTION_PADDING = 0.35;

export function padded(region: Region, ratio = DETECTION_PADDING): Region {
  const growX = region.width * ratio;
  const growY = region.height * ratio;
  return {
    x: region.x - growX / 2,
    y: region.y - growY / 2,
    width: region.width + growX,
    height: region.height + growY,
  };
}

/**
 * Clamps a region to the image, so a padded box at the edge does not ask
 * the canvas to read pixels that do not exist.
 *
 * Returns `undefined` when nothing of the region is inside the image — a
 * tap outside the photo, or a detection the padding pushed off it
 * entirely. A caller that drew a zero-width region would blur nothing
 * while believing it had.
 */
export function clamped(
  region: Region,
  imageWidth: number,
  imageHeight: number,
): Region | undefined {
  const left = Math.max(0, region.x);
  const top = Math.max(0, region.y);
  const right = Math.min(imageWidth, region.x + region.width);
  const bottom = Math.min(imageHeight, region.y + region.height);
  return right <= left || bottom <= top
    ? undefined
    : { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * A square region centred on a tap.
 *
 * Sized from the image rather than fixed in pixels, so one tap covers
 * roughly a head whether the photo is 600px or 4000px wide. A tenth of the
 * short edge is about right for a mirror shot and generous for a distant
 * one, which is the correct way round: a runner who taps is telling us
 * they want something gone.
 */
export const TAP_SIZE_RATIO = 0.1;

export function tapRegion(
  x: number,
  y: number,
  imageWidth: number,
  imageHeight: number,
): Region {
  const size = Math.min(imageWidth, imageHeight) * TAP_SIZE_RATIO;
  return { x: x - size / 2, y: y - size / 2, width: size, height: size };
}

/**
 * What a region covers on the photo: a detected face grown to the head, a
 * runner's own spot as they put it, and only the part that is on the photo.
 */
export function coveredRegion(
  region: BlurRegion,
  imageWidth: number,
  imageHeight: number,
): Region | undefined {
  return clamped(
    region.source === "detected" ? padded(region) : region,
    imageWidth,
    imageHeight,
  );
}

/**
 * The regions after a tap at `(x, y)`: a blur under the finger goes, and
 * anywhere else gains a new one.
 *
 * Any blur, the detector's too (owner, 2026-12-23): what counts is what the
 * runner sees covered, so a face is hit on its grown box. One tap takes one
 * blur, the smallest under the finger, and the newest of two the same size.
 */
export function afterTap(
  regions: readonly BlurRegion[],
  x: number,
  y: number,
  imageWidth: number,
  imageHeight: number,
): BlurRegion[] {
  let hit: { index: number; area: number } | undefined;
  for (const [index, region] of regions.entries()) {
    const shape = coveredRegion(region, imageWidth, imageHeight);
    if (shape === undefined || !isInside(shape, x, y)) continue;
    const area = shape.width * shape.height;
    if (hit === undefined || area <= hit.area) hit = { index, area };
  }
  if (hit !== undefined) {
    const { index: gone } = hit;
    return regions.filter((_region, index) => index !== gone);
  }
  return [
    ...regions,
    { ...tapRegion(x, y, imageWidth, imageHeight), source: "tapped" },
  ];
}

function isInside(shape: Region, x: number, y: number): boolean {
  return (
    x >= shape.x &&
    x <= shape.x + shape.width &&
    y >= shape.y &&
    y <= shape.y + shape.height
  );
}

/**
 * Maps a click on a displayed canvas back to image coordinates.
 *
 * The canvas is CSS-scaled to fit the column, so a tap at (100, 40) on
 * screen is somewhere else entirely in the photo. Getting this wrong
 * blurs the wrong part of the image, which looks like a broken feature
 * rather than a coordinate bug.
 */
export function toImageCoordinates(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  imageWidth: number,
  imageHeight: number,
): { x: number; y: number } {
  // A zero-sized rect means the element is not laid out yet; treating the
  // scale as 1 is wrong but finite, where dividing by zero is Infinity and
  // paints nothing anywhere.
  const scaleX = rect.width === 0 ? 1 : imageWidth / rect.width;
  const scaleY = rect.height === 0 ? 1 : imageHeight / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

/**
 * The sentence shown above the photo.
 *
 * **The wording is the artboard's and the distinctions in it are
 * deliberate.** "Auto-blur found nothing to cover" (round 28 #5), never
 * "no faces" — the app does not claim certainty it has not got. And when
 * there is no detector at all, it says so rather than reporting a clean
 * sweep it never made: "found nothing" after looking and after not
 * looking are the same sentence describing very different states, and
 * only one of them is honest.
 */
export function blurSummary(params: {
  detector: "ran" | "unavailable";
  detected: number;
  tapped: number;
  /**
  How many the detector found, whatever the runner has uncovered since.
  */
  found: number;
}): string {
  // Only a detector that ran can have found anything, so the count alone
  // says whether there is a claim to make.
  const detected =
    params.detected > 0
      ? `Auto-blur covered ${areasOf(params.detected)}.`
      : undefined;
  // Round 22, item 22: once the runner has tapped, the line is theirs,
  // after the detector's claim when it made one, and in place of "found
  // nothing" when it did not. Round 35 #51c puts it in Auto-blur's
  // grammar: "Auto-blur covered 2 areas. You covered 1 more. Tap one to
  // undo." With no claim before it there is nothing to be "more" than,
  // so the runner's count takes the noun: "You covered 2 areas."
  if (params.tapped > 0) {
    // Digits, as the packet quotes the ruling ("2 spots"): the runner is
    // counting what they did, and the number is what the tap changes.
    const yours = detected
      ? `You covered ${String(params.tapped)} more.`
      : `You covered ${areasOf(params.tapped)}.`;
    return [detected, yours, "Tap one to undo."].filter(Boolean).join(" ");
  }
  if (params.detector === "unavailable") {
    return "Auto-blur couldn't check this photo. Tap anything you want covered.";
  }
  // It did find something, and the runner uncovered it all (owner,
  // 2026-12-24).
  if (params.found > 0 && params.detected === 0) {
    return "Nothing is covered now. Tap the photo or a cell to blur an area.";
  }
  // Round 28 #5's two lines under "Check the blur", for a detector that
  // ran and a runner who has not tapped yet. Nothing is "posting" any
  // more: W3 waits for Use this photo, so the line says what to do here.
  return detected
    ? `Auto-blur covered ${areasOf(params.detected)}. Tap the photo or a cell to change it.`
    : "Auto-blur found nothing to cover. Tap the photo or a cell to blur an area.";
}

/**
 * W3's line with blur off (round 22, item 22), in the same slot as the
 * others: *"Not a warning colour; the sentence does the work."*
 */
export const BLUR_OFF_LINE =
  "Faces won't be blurred. Anyone in this photo can be recognised.";

/**
 * Digits, always (round 26, #18: "counts are digits, always, including
 * 'You blurred 1 spot.'") — "Auto-blur covered 1 area.", never "one area".
 */
function areasOf(count: number): string {
  return `${String(count)} area${count === 1 ? "" : "s"}`;
}

/**
 * The keyboard path's cells, in reading order: the photo split into a
 * 3 × 3 grid, each named by where it sits (R-84(b)).
 */
export const BLUR_CELLS = [
  "top-left",
  "top",
  "top-right",
  "left",
  "middle",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;

/**
The rectangle cell `index` covers, in image pixels.
*/
export function cellRegion(
  index: number,
  imageWidth: number,
  imageHeight: number,
): Region {
  const width = imageWidth / 3;
  const height = imageHeight / 3;
  return {
    x: (index % 3) * width,
    y: Math.floor(index / 3) * height,
    width,
    height,
  };
}

/**
 * Whether a region is this cell's to clear: the runner's own blur of exactly
 * the cell, or a face whose covered part has its middle in it. By its middle,
 * so each face belongs to one cell and the keyboard reaches every one.
 */
function isOfCell(
  region: BlurRegion,
  index: number,
  imageWidth: number,
  imageHeight: number,
): boolean {
  if (region.source === "detected") {
    const shape = coveredRegion(region, imageWidth, imageHeight);
    if (shape === undefined) return false;
    const column = Math.floor(((shape.x + shape.width / 2) * 3) / imageWidth);
    const row = Math.floor(((shape.y + shape.height / 2) * 3) / imageHeight);
    return row * 3 + column === index;
  }
  const cell = cellRegion(index, imageWidth, imageHeight);
  return (
    region.x === cell.x &&
    region.y === cell.y &&
    region.width === cell.width &&
    region.height === cell.height
  );
}

/**
Whether this cell holds a blur that pressing it would clear.
*/
export function isCellBlurred(
  regions: readonly BlurRegion[],
  index: number,
  imageWidth: number,
  imageHeight: number,
): boolean {
  return regions.some((region) =>
    isOfCell(region, index, imageWidth, imageHeight),
  );
}

/**
 * The keyboard's tap: clear what the cell holds, faces included (owner,
 * 2026-12-23), or blur the whole cell when it holds nothing. The new region
 * is the runner's, so the summary credits them ("You covered 1 area."),
 * exactly as a tap does.
 */
export function afterCell(
  regions: readonly BlurRegion[],
  index: number,
  imageWidth: number,
  imageHeight: number,
): BlurRegion[] {
  const others = regions.filter(
    (region) => !isOfCell(region, index, imageWidth, imageHeight),
  );
  if (others.length < regions.length) return others;
  return [
    ...regions,
    { ...cellRegion(index, imageWidth, imageHeight), source: "tapped" },
  ];
}

/**
 * The detector's answer as regions to blur.
 *
 * Pure, and here rather than inline in the component, because inline its
 * wrong branch was a crash rather than a wrong answer: reading
 * `outcome.faces` on an `unavailable` outcome throws inside a React
 * effect, which a test can only observe as the runner losing the screen.
 * Asked directly it is simply the wrong list.
 */
export function detectedRegions(outcome: DetectionAnswer): BlurRegion[] {
  return outcome.status === "ran"
    ? outcome.faces.map((face) => ({ ...face, source: "detected" }))
    : [];
}

/**
 * What a detector answered.
 *
 * Defined here, where the regions are, and imported by `detect.ts` as
 * `DetectionOutcome` rather than declared twice. A union rather than a
 * status plus an optional list: `faces` is not optional on an answer that
 * ran, and writing it as though it were needs a `?? []` for a case the
 * type already rules out.
 */
export type DetectionAnswer =
  { status: "ran"; faces: readonly Region[] } | { status: "unavailable" };
