/**
 * Drawing the blur into the image.
 *
 * Kept apart from `./regions` (arithmetic, no DOM) and `./detect` (a
 * model, no drawing) so each is testable on its own terms: this one needs
 * a canvas, and only this one does.
 */
import { coveredRegion, type BlurRegion, type Region } from "./regions";

/**
 * How many blocks wide a region is scaled down to before being drawn back up.
 * Pixelation, not `ctx.filter = "blur()"`: deblurring a gaussian is a known
 * attack, while downsampling throws the information away, and a stranger can
 * download this file.
 */
export const PIXEL_BLOCKS = 6;

/**
 * Paints the photo and then destroys the pixels under each region.
 *
 * Regions are drawn one at a time onto the same canvas, so overlapping
 * taps compound rather than fighting. Detected regions are padded; tapped
 * ones are not — a runner tapping has already chosen the spot, and
 * growing it would move the blur away from where they pointed.
 */
export function paintBlurred(
  canvas: HTMLCanvasElement,
  image: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  regions: readonly BlurRegion[],
): void {
  canvas.width = imageWidth;
  canvas.height = imageHeight;
  const context = canvas.getContext("2d");
  // Null only when the canvas already has a context of another type, which
  // cannot happen here. Return, not throw, inside an upload.
  if (!context) return;
  paintOnto(context, image, imageWidth, imageHeight, regions);
}

/**
 * Everything `paintBlurred` decides, against a context and not a canvas: the
 * workers test pool has no canvas, and a context is an interface a fake can
 * satisfy.
 */
export function paintOnto(
  context: Pick<
    CanvasRenderingContext2D,
    "drawImage" | "canvas" | "imageSmoothingEnabled"
  >,
  image: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  regions: readonly BlurRegion[],
): void {
  context.drawImage(image, 0, 0, imageWidth, imageHeight);

  for (const region of regions) {
    const shape = coveredBlocks(region, imageWidth, imageHeight);
    if (shape === undefined) continue;
    pixelate(context, shape);
  }
}

/**
 * The rectangle a region covers and the blocks it is reduced to, or nothing
 * for one that is not on the photo. The iPhone app's blur is held to this
 * (design 423).
 */
export function coveredBlocks(
  region: BlurRegion,
  imageWidth: number,
  imageHeight: number,
): (Region & { columns: number; rows: number }) | undefined {
  const shape = coveredRegion(region, imageWidth, imageHeight);
  return (
    shape && {
      ...shape,
      columns: PIXEL_BLOCKS,
      rows: Math.max(
        1,
        Math.round((shape.height / shape.width) * PIXEL_BLOCKS),
      ),
    }
  );
}

/**
 * Replaces a rectangle with a scaled-down, scaled-up copy of itself.
 *
 * `imageSmoothingEnabled = false` on the way back up is what makes this
 * blocks rather than a soft smear; with smoothing on, the upscale
 * interpolates and reintroduces a plausible face.
 */
function pixelate(
  context: Pick<
    CanvasRenderingContext2D,
    "drawImage" | "canvas" | "imageSmoothingEnabled"
  >,
  shape: Region & { columns: number; rows: number },
): void {
  const { columns: smallWidth, rows: smallHeight } = shape;

  const isPrevious = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = false;
  context.drawImage(
    context.canvas,
    shape.x,
    shape.y,
    shape.width,
    shape.height,
    shape.x,
    shape.y,
    smallWidth,
    smallHeight,
  );
  context.drawImage(
    context.canvas,
    shape.x,
    shape.y,
    smallWidth,
    smallHeight,
    shape.x,
    shape.y,
    shape.width,
    shape.height,
  );
  context.imageSmoothingEnabled = isPrevious;
}

/**
 * The blurred image as a file to upload.
 *
 * **JPEG, and the original is never a fallback.** If the canvas cannot
 * produce a blob the upload does not happen — handing back the source
 * bytes "just this once" would send exactly the frame W3 promises never
 * leaves the device, and it would do it silently.
 */
export async function blurredFile(
  canvas: HTMLCanvasElement,
  fileName: string,
): Promise<File | undefined> {
  const blob = await new Promise<Blob | undefined>((resolve) => {
    canvas.toBlob(
      (result) => {
        resolve(result ?? undefined);
      },
      "image/jpeg",
      0.92,
    );
  });
  return blob === undefined
    ? undefined
    : new File([blob], fileName, { type: "image/jpeg" });
}
