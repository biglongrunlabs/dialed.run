import { describe, expect, it } from "vitest";

import {
  FLAT_ON_THE_FLOOR,
  PHOTO_ADDED,
  PHOTO_DID_NOT_UPLOAD,
  PHOTO_NOT_ADDED,
  whoWillSee,
} from "../../src/modules/feed/entries/added-photo-words";
import { kitPhotosFull } from "../../src/lib/photo-constraints";

/**
 * The owner's words for a photo added to a saved run (2027-01-01, #2614).
 */
describe("whoWillSee", () => {
  it.each([
    ["private", undefined],
    // Nothing can write it yet, and it is stored again as private.
    ["groups", undefined],
    ["runners", "This run is shared. Runners see the photo once it's checked."],
    [
      "world",
      "This run is public. Anyone with the link sees the photo once it's checked.",
    ],
  ] as const)("says who sees a %s run's photo", (audience, said) => {
    expect(whoWillSee({ audience, underReview: false })).toBe(said);
  });

  it("says nothing while the run is hidden, as nobody else would see it", () => {
    for (const audience of ["runners", "world"] as const) {
      expect(whoWillSee({ audience, underReview: true })).toBeUndefined();
    }
  });
});

it("says the rest in the approved words", () => {
  expect([
    FLAT_ON_THE_FLOOR,
    PHOTO_ADDED,
    PHOTO_NOT_ADDED,
    PHOTO_DID_NOT_UPLOAD,
    kitPhotosFull(),
  ]).toStrictEqual([
    "Flat on the floor works best.",
    "Photo added.",
    "Photo not added",
    "The photo didn't upload. Your run is as it was.",
    "This kit already has 4 photos, the most it can hold.",
  ]);
});
