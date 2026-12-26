import { describe, expect, it } from "vitest";

import {
  pixelBudgetRefusal,
  unreadablePhotoRefusal,
} from "../../src/lib/photo-pipeline";
import { headerRefusal } from "../../src/lib/photo-refusal";
import { oversizedJpegHeader } from "../feed/photos-fixture";

/**
 * Why a photo's header refuses it, as a sentence and a reason (design 393).
 */
describe("headerRefusal", () => {
  it("says a picture over the pixel budget is too large, and bytes that are none unreadable", () => {
    expect(headerRefusal(oversizedJpegHeader(6000, 4000))).toStrictEqual([
      pixelBudgetRefusal,
      { reason: "too-large" },
    ]);
    expect(headerRefusal(new Uint8Array([1, 2, 3]))).toStrictEqual([
      unreadablePhotoRefusal(),
      { reason: "unreadable" },
    ]);
  });

  it("says nothing of one the budget takes", () => {
    expect(headerRefusal(oversizedJpegHeader(64, 48))).toBeUndefined();
  });
});
