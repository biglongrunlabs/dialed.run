import { useState } from "react";
import type { JSX } from "react";

import { colorHexSchema } from "../../../lib/contracts";
import { ACTION_PILL, Dotted, Mono, SECONDARY_PILL, Sheet } from "../../../ui";

/**
 * §AH's level 2: the exact shade, reached only from a chosen name, so
 * `colorName` is required.
 *
 * No photo, no sampler: the field stands alone rather than showing a control
 * that cannot do anything.
 *
 * The photo must be the app's own, the stored card (same-origin) or the held
 * file's blob URL: a cross-origin image taints the canvas and `getImageData`
 * throws.
 */
const SWATCH_PX = 18;

/**
 * Which pixel of the photo a tap landed on. Apart from the canvas work, which
 * a test environment with no 2d context cannot run. Clamped because a tap on
 * the right or bottom edge gives 1, and `1 * width` is one pixel past the end.
 */
function clampToPixel(fraction: number, size: number): number {
  return Math.min(Math.max(Math.floor(fraction * size), 0), size - 1);
}

export function pixelAt(
  fractionX: number,
  fractionY: number,
  width: number,
  height: number,
): { x: number; y: number } {
  return {
    x: clampToPixel(fractionX, width),
    y: clampToPixel(fractionY, height),
  };
}

/**
 * `#rrggbb`, lowercase and always six digits.
 *
 * Padded because a channel under 16 is one hex digit — a near-black pixel
 * would otherwise read `#0a11` and fail the schema that stores it.
 */
function channelHex(value: number): string {
  return value.toString(16).padStart(2, "0");
}

export function toHex(red: number, green: number, blue: number): string {
  return `#${channelHex(red)}${channelHex(green)}${channelHex(blue)}`;
}

/**
 * `#rrggbb` from the channels `getImageData` answers with. Takes the whole
 * buffer so a test can reach the short-buffer case.
 */
export function hexFromPixel(
  data: Uint8ClampedArray | readonly number[],
): string | undefined {
  // One guard on the length, not one per channel: two of the three could
  // never decide anything.
  const channels = [...data].slice(0, 3);
  if (channels.length < 3) return;
  return `#${channels.map((channel) => channelHex(channel)).join("")}`;
}

/**
 * The pixel under the ring, as `#rrggbb`.
 *
 * A tap, deliberately: *"no magnifier, no drag"*. The image is drawn to an
 * offscreen canvas at its natural size and read once, so the reading is of
 * the photo rather than of whatever the browser scaled it to on screen.
 * The preview shows the photo's centred square (`object-cover`), so the
 * tap is placed in that square and then in the photo.
 *
 * **Takes the tapped element, not an image.** The image is found from it,
 * which is what makes "there is no image" a case a test can produce — a
 * ref read inside a click handler is never unset by the time the handler
 * runs, so a guard on one is a branch no input can reach.
 */
export function sampleFromTarget(
  target: HTMLElement,
  clientX: number,
  clientY: number,
): string | undefined {
  const image = target.querySelector("img");
  if (image === null) return;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (context === null) return;
  context.drawImage(image, 0, 0);
  const box = target.getBoundingClientRect();
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const { x, y } = pixelAt(
    (clientX - box.left) / box.width,
    (clientY - box.top) / box.height,
    side,
    side,
  );
  const left = Math.floor((image.naturalWidth - side) / 2);
  const top = Math.floor((image.naturalHeight - side) / 2);
  return hexFromPixel(context.getImageData(left + x, top + y, 1, 1).data);
}

export interface ShadeSheetProps {
  open: boolean;
  /**
   * The chosen name, sentence-cased.
   */
  colorName: string;
  value: string;
  photoUrl?: string | undefined;
  onUse: (hex: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function ShadeSheet({
  open,
  colorName,
  value,
  photoUrl,
  onUse,
  onClear,
  onClose,
}: Readonly<ShadeSheetProps>): JSX.Element {
  const [hex, setHex] = useState(value);
  const parsed = colorHexSchema.safeParse(hex.trim().toLowerCase());
  // Transparent, never a guess: the square must not show a colour the field
  // does not say.
  const swatchColor = parsed.success ? parsed.data : "transparent";

  return (
    <Sheet open={open} onClose={onClose} label="Exact shade">
      <div className="flex flex-col gap-4">
        <p className="m-0 text-muted">
          <Mono step="xs">
            <Dotted parts={[colorName, "optional"]} />
          </Mono>
        </p>

        {photoUrl === undefined ? undefined : (
          <button
            type="button"
            className="target cursor-pointer border-none bg-transparent p-0"
            onClick={(event) => {
              const sampled = sampleFromTarget(
                event.currentTarget,
                event.clientX,
                event.clientY,
              );
              // A tap the canvas could not answer for leaves what the
              // runner typed alone, rather than blanking the field.
              if (sampled !== undefined) setHex(sampled);
            }}
          >
            <img
              src={photoUrl}
              alt="Tap to sample a shade"
              className="aspect-square w-full rounded-field object-cover"
            />
          </button>
        )}

        <label
          className="target flex flex-col gap-2 text-label"
          htmlFor="colorHex"
        >
          <Mono step="sm">Hex</Mono>
          <span
            data-part="hex-field"
            className="flex min-h-12 items-center gap-3 rounded-field border border-hairline bg-ground px-4"
          >
            {/* Decorative: the hex beside it is the value, in words. */}
            <span
              aria-hidden="true"
              // The rendered colour, so a test can read it without parsing a style
              // string.
              data-swatch={swatchColor}
              // Round 55 · 191c: --hairline-2, which separates navy from ink.
              className="shrink-0 rounded-tight border border-hairline-2"
              style={{
                width: SWATCH_PX,
                height: SWATCH_PX,
                backgroundColor: swatchColor,
              }}
            />
            <input
              id="colorHex"
              name="colorHex"
              value={hex}
              onChange={(event) => {
                setHex(event.target.value);
              }}
              className="min-w-0 flex-1 border-none bg-transparent py-3 text-ink"
            />
          </span>
        </label>
        <p className="m-0 text-small text-quiet">
          {photoUrl === undefined
            ? "Type it, or paste what the brand published."
            : "Tap the photo to sample, or type it."}
        </p>
        {parsed.success || hex.trim() === "" ? undefined : (
          <span className="self-start bg-failure px-3 py-2 text-small text-accent-ink">
            {/* No join: this schema only ever gives one message. */}
            {parsed.error.issues.map((issue) => issue.message)}
          </span>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            aria-disabled={parsed.success ? undefined : true}
            onClick={() => {
              if (parsed.success) onUse(parsed.data);
            }}
            className={`target ${ACTION_PILL}`}
          >
            Use this
          </button>
          <button
            type="button"
            onClick={() => {
              setHex("");
              onClear();
            }}
            className={`target ${SECONDARY_PILL}`}
          >
            Clear
          </button>
        </div>
      </div>
    </Sheet>
  );
}
