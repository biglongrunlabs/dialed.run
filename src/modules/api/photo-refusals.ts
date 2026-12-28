/**
 * What the app is told of a photo upload the pipeline refused (design
 * 393): each reason's code, so the app can say what to do about it.
 */
import type { UploadRefusal } from "../../lib/photo-refusal";
import { Refused, type PhotoProblem } from "./answers";

/**
The code for why an upload was refused.
*/
export function photoProblem({ reason }: UploadRefusal): PhotoProblem {
  switch (reason) {
    case "type": {
      return "PHOTO_TYPE_UNSUPPORTED";
    }
    case "too-large": {
      return "PAYLOAD_TOO_LARGE";
    }
    case "unreadable": {
      return "PHOTO_UNREADABLE";
    }
    case "held": {
      return "PHOTOS_BEING_CHECKED";
    }
    case "kit-full": {
      return "KIT_PHOTOS_FULL";
    }
    case "day-limit": {
      return "RATE_LIMITED";
    }
  }
}

/**
 * The refusal as a row answers it: the day's limit with the seconds until
 * it lets the runner add more, counted from `now`.
 */
export function refusedPhoto(refusal: UploadRefusal, now: number): Refused {
  return new Refused(
    photoProblem(refusal),
    refusal.reason === "day-limit"
      ? Math.max(1, refusal.until - now)
      : undefined,
  );
}
