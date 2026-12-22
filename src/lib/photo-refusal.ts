/**
 * Why a photo upload was refused, as a value beside the sentence a screen
 * shows (design 393): the app's API answers each with a code of its own,
 * and a sentence is not something to branch on.
 *
 * In lib because the closet's pipeline and the feed's both raise it, and
 * neither may import the other.
 */
import { photoRefusal, pixelBudgetRefusal } from "./photo-pipeline";

/**
 * - `type`: not a type we take;
 * - `too-large`: over the byte limit, or over the pixel budget;
 * - `unreadable`: empty, or no picture we can decode;
 * - `held`: as many of the runner's photos as may wait are being checked;
 * - `kit-full`: the kit has all the photos it can hold;
 * - `day-limit`: the day's uploads are used up, until `until` (epoch
 *   seconds).
 */
export type UploadRefusal =
  | {
      readonly reason:
        "type" | "too-large" | "unreadable" | "held" | "kit-full";
    }
  | { readonly reason: "day-limit"; readonly until: number };

/**
What each module's own photo error extends: its sentence, and why.
*/
export class PhotoRefusedError extends Error {
  readonly refusal: UploadRefusal;

  constructor(message: string, refusal: UploadRefusal) {
    super(message);
    this.refusal = refusal;
  }
}

/**
 * Why these bytes may not be decoded, by their header alone
 * (`photoRefusal`), with its sentence; nothing when they may.
 */
export function headerRefusal(
  bytes: Uint8Array,
): readonly [sentence: string, refusal: UploadRefusal] | undefined {
  const sentence = photoRefusal(bytes);
  if (sentence === undefined) return undefined;
  return [
    sentence,
    { reason: sentence === pixelBudgetRefusal ? "too-large" : "unreadable" },
  ];
}
