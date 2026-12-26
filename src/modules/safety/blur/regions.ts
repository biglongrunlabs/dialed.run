/**
 * The geometry half of W3, and the sentences about it — pure, so both can
 * be tested without a canvas.
 *
 * The drawing lives in `./paint.ts` and the detector in `./detect.ts`,
 * because those need a DOM and a model respectively and this needs
 * neither.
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
 * Grows a detected box so the blur covers the head: detectors return a tight
 * box around the landmarks, and blurring only that leaves hairline, ears and
 * jaw recognisable. 35% is a visual judgement, not a measured one.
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
 * Returns `undefined` when nothing of the region is inside the image: a
 * tap or a detection wholly outside the photo. A caller that drew a
 * zero-width region would blur nothing while believing it had.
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
 * The regions after a tap at `(x, y)`: the runner's latest spot under the
 * finger is undone, and anywhere else gains a new one. A detected face is not
 * undone this way: the Blur faces toggle is how a runner declines it.
 */
export function afterTap(
  regions: readonly BlurRegion[],
  x: number,
  y: number,
  imageWidth: number,
  imageHeight: number,
): BlurRegion[] {
  const hit = regions.findLastIndex(
    (region) =>
      region.source === "tapped" &&
      x >= region.x &&
      x <= region.x + region.width &&
      y >= region.y &&
      y <= region.y + region.height,
  );
  if (hit !== -1) return regions.filter((_region, index) => index !== hit);
  return [
    ...regions,
    { ...tapRegion(x, y, imageWidth, imageHeight), source: "tapped" },
  ];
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
 * The sentence shown above the photo. It never says "no faces", and with no
 * detector it says it could not check until the runner taps: "found nothing"
 * after not looking would be a false claim.
 */
export function blurSummary(params: {
  detector: "ran" | "unavailable";
  detected: number;
  tapped: number;
}): string {
  // Only a detector that ran can have found anything, so the count alone
  // says whether there is a claim to make.
  const detected =
    params.detected > 0
      ? `Auto-blur covered ${areasOf(params.detected)}.`
      : undefined;
  // Once the runner has tapped, the line is theirs, after the detector's claim
  // when it made one. With no claim there is nothing to be "more" than, so
  // their count takes the noun.
  if (params.tapped > 0) {
    const yours = detected
      ? `You covered ${String(params.tapped)} more.`
      : `You covered ${areasOf(params.tapped)}.`;
    return [detected, yours, "Tap one to undo."].filter(Boolean).join(" ");
  }
  if (params.detector === "unavailable") {
    return "Auto-blur couldn't check this photo. Tap anything you want covered.";
  }
  // The detector ran and the runner has not tapped yet, so the line says what
  // they can do here.
  return detected
    ? `Auto-blur covered ${areasOf(params.detected)}. Tap the photo or a square to change it.`
    : "Auto-blur found nothing to cover. Tap the photo or a cell to blur an area.";
}

/**
 * W3's line with blur off (round 22, item 22), in the same slot as the
 * others: *"Not a warning colour; the sentence does the work."*
 */
export const BLUR_OFF_LINE =
  "Faces won't be blurred. Anyone in this photo can be recognized.";

/**
Digits, always: "1 area", never "one area".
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
The index of the runner's own region that is exactly this cell, or -1.
*/
function cellIndexIn(
  regions: readonly BlurRegion[],
  index: number,
  imageWidth: number,
  imageHeight: number,
): number {
  const cell = cellRegion(index, imageWidth, imageHeight);
  return regions.findIndex(
    (region) =>
      region.source === "tapped" &&
      region.x === cell.x &&
      region.y === cell.y &&
      region.width === cell.width &&
      region.height === cell.height,
  );
}

/**
Whether the runner has blurred this cell from the keyboard.
*/
export function isCellBlurred(
  regions: readonly BlurRegion[],
  index: number,
  imageWidth: number,
  imageHeight: number,
): boolean {
  return cellIndexIn(regions, index, imageWidth, imageHeight) !== -1;
}

/**
 * The keyboard's tap: blur the whole cell, or — pressed again — undo it.
 * The runner's region, so the summary credits them ("You covered 1
 * area."), exactly as a tap does.
 */
export function afterCell(
  regions: readonly BlurRegion[],
  index: number,
  imageWidth: number,
  imageHeight: number,
): BlurRegion[] {
  const hit = cellIndexIn(regions, index, imageWidth, imageHeight);
  if (hit !== -1) return regions.filter((_region, at) => at !== hit);
  return [
    ...regions,
    { ...cellRegion(index, imageWidth, imageHeight), source: "tapped" },
  ];
}

/**
The detector's answer as regions to blur: none when it was `unavailable`.
*/
export function detectedRegions(outcome: DetectionAnswer): BlurRegion[] {
  return outcome.status === "ran"
    ? outcome.faces.map((face) => ({ ...face, source: "detected" }))
    : [];
}

/**
 * What a detector answered. A union, so `faces` exists only on an answer that
 * ran. `detect.ts` imports it as `DetectionOutcome`.
 */
export type DetectionAnswer =
  { status: "ran"; faces: readonly Region[] } | { status: "unavailable" };
