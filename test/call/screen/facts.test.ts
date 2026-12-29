/**
 * How the screen reads the view model: a drawn line's parts, the count's
 * reading, and the words it puts together.
 */
import { describe, expect, it } from "vitest";

import { CALL_VERDICT_THRESHOLD } from "../../../src/lib/contracts";
import {
  countedLine,
  drawn,
  PART_MARK,
  verdictsCounted,
} from "../../../src/modules/call/screen/facts";
import {
  countedWords,
  moreWords,
  tagWords,
} from "../../../src/modules/call/screen/words";
import { belowThresholdCall, drawnFrom, probableCall } from "./fixtures";

describe("a drawn line", () => {
  it("comes back in the parts between its marks", () => {
    expect(drawn("DIALED 8 OF 9 · 32–41°")).toStrictEqual([
      "DIALED 8 OF 9",
      "32–41°",
    ]);
  });

  it("is one part when the line has no mark", () => {
    expect(drawn("NO VERDICTS YET")).toStrictEqual(["NO VERDICTS YET"]);
  });

  it("splits at the mark the evidence lines are typed with", () => {
    expect(PART_MARK).toBe(" · ");
    const { view } = drawnFrom(probableCall());

    expect(view.pieces.map((piece) => drawn(piece.line.shown))).toStrictEqual([
      ["DIALED 8 OF 9", "32–41°"],
      ["TOO MUCH ONCE", "32–41°"],
      ["RUNNERS IN YOUR CLIMATE", "78% AT 32–41°"],
      ["NO VERDICTS YET"],
    ]);
  });
});

describe("the count below the threshold", () => {
  it("is the threshold less what remains", () => {
    const { view } = drawnFrom(belowThresholdCall(8));
    if (view.header.kind !== "count") throw new Error("not a count");

    expect(view.header.remaining).toBe(7);
    expect(verdictsCounted(view.header)).toBe(8);
  });

  it("reads as Round 62's 362 words it, against the contract's threshold", () => {
    expect(CALL_VERDICT_THRESHOLD).toBe(15);
    expect(countedLine(0)).toBe("0 of 15 verdicts counted");
    expect(countedLine(8)).toBe("8 of 15 verdicts counted");
  });
});

describe("the screen's words", () => {
  it("fill their counts", () => {
    expect(moreWords(2)).toStrictEqual({
      shown: "2 more",
      said: "2 more why-nots",
    });
    expect(moreWords(1)).toStrictEqual({
      shown: "1 more",
      said: "1 more why-not",
    });
    expect(countedWords(3, 15)).toBe("3 of 15 verdicts counted");
  });

  it("say the heading's tag with a comma before the verb, and draw it as typed", () => {
    expect(tagWords("No forecast")).toStrictEqual({
      shown: "No forecast",
      said: "No forecast,",
    });
  });
});
