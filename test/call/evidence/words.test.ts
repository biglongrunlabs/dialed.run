import { describe, expect, it } from "vitest";

import { fill } from "../../../src/modules/call/evidence/words";
import { words } from "../../../src/modules/call/evidence/words-data";

const keysBy = (origin: string): string[] =>
  Object.entries(words)
    .filter(([, word]) => word.origin === origin)
    .map(([key]) => key);

describe("words", () => {
  it("lists the guesses, so adding one is a visible change", () => {
    expect(keysBy("guess")).toEqual([
      "flagTooMuch",
      "flagNotEnough",
      "cohortClimate",
      "cohortEveryone",
      "worksAt",
      "warmRuns",
      "skipPiece",
      "probable",
      "borrowedFromRunners",
      "sourceOthers",
      "bestGuessBody",
      "moreVerdictOne",
    ]);
  });

  it("lists the owner's wording", () => {
    expect(keysBy("owner")).toEqual([
      "borrowedNoVerdicts",
      "borrowedFromCloset",
      "answerFlagged",
      "answerLeftOut",
      "answerLeftOutNoRuns",
      "answerRanked",
      "answerRankedNoForecast",
      "answerDialedOnly",
      "answerDialedBoth",
      "noPlaceBody",
      "whyNotOne",
      "whyNotMany",
    ]);
  });

  it("lists the board's copy", () => {
    expect(keysBy("board")).toEqual([
      "once",
      "twice",
      "times",
      "runOne",
      "runMany",
      "pieceDialed",
      "noVerdicts",
      "coldRuns",
      "air",
      "confident",
      "probableAllRuns",
      "borrowed",
      "sourceClimate",
      "bestGuess",
      "untilFirstCall",
      "moreVerdictMany",
      "wearThis",
      "probablyWear",
      "whyNotQuestion",
      "noForecast",
      "noForecastBody",
      "whyNot",
      "more",
      "verdictsCounted",
      "noneCounted",
      "coverage",
      "noneYet",
      "runnersTitle",
      "runnersDialed",
      "lastThreeDays",
      "lastTwoWeeks",
      "title",
      "effort",
      "effortLine",
      "logRun",
      "today",
      "tomorrow",
      "sheetTitle",
      "day",
      "time",
      "now",
      "usual",
      "otherTime",
      "todayOnly",
      "pick",
      "showHour",
    ]);
  });

  it("lists the spoken forms of the drawn lines", () => {
    const said = keysBy("said");
    expect(said).toEqual([
      "pieceDialedSaid",
      "flagTooMuchSaid",
      "flagNotEnoughSaid",
      "cohortClimateSaid",
      "cohortEveryoneSaid",
      "worksAtSaid",
      "noVerdictsSaid",
      "confidentSaid",
      "probableSaid",
      "probableAllRunsSaid",
    ]);
  });

  it("types no slot bracket, since the Call draws none (Round 62, 364.1)", () => {
    for (const [key, word] of Object.entries(words)) {
      expect(word.text, key).not.toMatch(/[[\]]/);
    }
  });

  it("holds the screen's words as Rounds 62, 63, 69 and 71 and the owner give them", () => {
    const from = Object.keys(words).indexOf("noForecast");
    expect(
      Object.fromEntries(
        Object.entries(words)
          .slice(from)
          .map(([key, word]) => [key, word.text]),
      ),
    ).toStrictEqual({
      noForecast: "No forecast",
      noForecastBody:
        "There's no forecast for this hour, so this Call comes from all your runs.",
      noPlaceBody:
        "We don't know where you run, so there's no forecast. This Call comes from all your runs.",
      whyNot: "Why not",
      more: "{count} more",
      whyNotOne: "why-not",
      whyNotMany: "why-nots",
      verdictsCounted: "{counted} of {threshold} verdicts counted",
      noneCounted:
        "Verdicts count on runs with conditions. Yours so far have none.",
      coverage: "Your verdicts by temperature",
      noneYet: "None yet",
      runnersTitle: "Runners in these conditions",
      runnersDialed: "{dialed} of {runners} dialed",
      lastThreeDays: "Last 3 days",
      lastTwoWeeks: "Last 2 weeks",
      title: "The Call",
      effort: "Effort",
      effortLine:
        "Dress lighter for harder runs: a workout feels about {step} warmer.",
      logRun: "Log a run",
      today: "Today",
      tomorrow: "Tomorrow",
      sheetTitle: "When",
      day: "Day",
      time: "Time",
      now: "Now",
      usual: "Usual",
      otherTime: "Other time",
      todayOnly: "Today only",
      pick: "Pick",
      showHour: "Show this hour",
    });
  });

  it("fills every slot, however often it appears", () => {
    expect(fill("pieceDialed", { dialed: "8", of: "9", band: "41–50°" })).toBe(
      "DIALED 8 OF 9 · 41–50°",
    );
    expect(fill("noVerdicts", {})).toBe("NO VERDICTS YET");
  });
});
