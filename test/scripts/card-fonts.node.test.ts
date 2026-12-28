import { describe, expect, it } from "vitest";

import {
  SLICE_CODEPOINTS,
  SLICE_GAP,
  cutName,
  sliceCodepoints,
} from "../../scripts/card-fonts/slices";

/**
 * How a card's fallback face is cut into slices (#966, design 343): each
 * slice a row of its first character and the runs and gaps after it, small
 * enough to read for one card, and ended at a wide gap so it covers little
 * the face does not hold.
 */

function run(first: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => first + index);
}

describe("sliceCodepoints", () => {
  it("is no slices for no characters", () => {
    expect(sliceCodepoints([])).toStrictEqual([]);
  });

  it("is a short run's first character and its length", () => {
    expect(sliceCodepoints([0x30_a3, 0x30_a1, 0x30_a2])).toStrictEqual([
      [0x30_a1, 3],
    ]);
  });

  it("reads each character once, however often the face maps it", () => {
    expect(sliceCodepoints([5, 5, 6])).toStrictEqual([[5, 2]]);
  });

  it("writes the gaps between its runs, so what it lacks is known (#1673)", () => {
    expect(sliceCodepoints([65, 66, 67, 70, 72, 73])).toStrictEqual([
      [65, 3, 2, 1, 1, 2],
    ]);
  });

  it("spans a gap of the limit, and ends a slice at a wider one", () => {
    expect(sliceCodepoints([100, 100 + SLICE_GAP])).toStrictEqual([
      [100, 1, SLICE_GAP - 1, 1],
    ]);
    expect(sliceCodepoints([100, 101 + SLICE_GAP])).toStrictEqual([
      [100, 1],
      [101 + SLICE_GAP, 1],
    ]);
  });

  it("holds at most its share of characters, and starts the next with the rest", () => {
    const whole = run(0x4e_00, SLICE_CODEPOINTS);
    expect(sliceCodepoints(whole)).toStrictEqual([[0x4e_00, SLICE_CODEPOINTS]]);
    expect(
      sliceCodepoints(run(0x4e_00, SLICE_CODEPOINTS * 2 + 1)),
    ).toStrictEqual([
      [0x4e_00, SLICE_CODEPOINTS],
      [0x4e_00 + SLICE_CODEPOINTS, SLICE_CODEPOINTS],
      [0x4e_00 + SLICE_CODEPOINTS * 2, 1],
    ]);
  });

  it("counts a slice's share afresh after a gap", () => {
    const before = run(0, 10);
    const after = run(1000, SLICE_CODEPOINTS);
    expect(sliceCodepoints([...before, ...after])).toStrictEqual([
      [0, 10],
      [1000, SLICE_CODEPOINTS],
    ]);
  });

  it("is a thousand characters and a gap of sixty-four", () => {
    expect(SLICE_CODEPOINTS).toBe(1000);
    expect(SLICE_GAP).toBe(64);
  });
});

describe("cutName", () => {
  it("ends a face's name in a hash of how it was cut, the same each time", () => {
    const name = cutName("noto-sans-jp", ["pin", [[65, 3]]]);
    expect(name).toMatch(/^noto-sans-jp-[\da-f]{8}$/u);
    expect(cutName("noto-sans-jp", ["pin", [[65, 3]]])).toBe(name);
  });

  it("is another name for another source or other slices, so no set is written over (#1674)", () => {
    const names = [
      cutName("noto-sans-jp", ["pin", [[65, 3]]]),
      cutName("noto-sans-jp", ["other pin", [[65, 3]]]),
      cutName("noto-sans-jp", ["pin", [[65, 4]]]),
    ];
    expect(new Set(names).size).toBe(names.length);
  });
});
