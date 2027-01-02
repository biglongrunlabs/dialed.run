/**
 * What D says of a photo added to a saved run (Round 74 · 441; the words
 * are the owner's, 2027-01-01). The app says the same (#2614).
 *
 * A plain file, so the screen and its tests reach it without the server.
 */
import { writableAudienceOf } from "../../../lib/contracts";
import type { Audience } from "../../../lib/contracts";

/**
Under Add photo while the run has none, as on the kit step.
*/
export const FLAT_ON_THE_FLOOR = "Flat on the floor works best.";

export const PHOTO_ADDED = "Photo added.";

/**
The band's kicker, whatever kept the photo off the run.
*/
export const PHOTO_NOT_ADDED = "Photo not added";

/**
The photo did not go up, and the same one may.
*/
export const PHOTO_DID_NOT_UPLOAD =
  "The photo didn't upload. Your run is as it was.";

const WHO_WILL_SEE = {
  private: undefined,
  runners: "This run is shared. Runners see the photo once it's checked.",
  world:
    "This run is public. Anyone with the link sees the photo once it's checked.",
} as const;

/**
 * Who will see a photo added now, for the blur step to say before it is
 * used. Nothing for a run only its runner sees: a private one, and one
 * hidden while we check it, whose photo nobody else sees once checked.
 */
export function whoWillSee(
  entry: Readonly<{ audience: Audience; underReview: boolean }>,
): string | undefined {
  return entry.underReview
    ? undefined
    : WHO_WILL_SEE[writableAudienceOf(entry.audience)];
}
