/**
 * Where the iPhone app gets each of the Call's words: rows and their types
 * only. Every row has the shape of every other, so fallow skips this file
 * (`.fallowrc.jsonc`); the code that reads the rows is in `golden-vectors.ts`.
 */
import type { WordKey } from "../../src/modules/call/evidence/words";

/**
 * The vectors that hold a word inside a longer phrase.
 */
export type PhraseVectors =
  | "countedWords"
  | "dayWords"
  | "effortLineWords"
  | "moreWords"
  | "runnersWords";

/**
 * Where the iPhone app gets one of the Call's words:
 *
 * - `api`: inside a sentence `GET /v1/call` sends;
 * - `app`: the app holds it, checked against `words`, or against the vectors
 *   `heldIn` names when it is only ever part of a phrase;
 * - `nowhere`: the app's Call does not use it, and `why`.
 */
export type WordSource =
  | { readonly from: "api" }
  | { readonly from: "app"; readonly heldIn: PhraseVectors | "words" }
  | { readonly from: "nowhere"; readonly why: string };

const FROM_API = { from: "api" } as const;
const HELD = { from: "app", heldIn: "words" } as const;

/**
 * Every word of the Call, so a new one does not compile until someone says
 * where the app gets it. `words` lists its lines in this order.
 */
export const WORD_SOURCES = {
  once: FROM_API,
  twice: FROM_API,
  times: FROM_API,
  runOne: FROM_API,
  runMany: FROM_API,
  pieceDialed: FROM_API,
  pieceDialedSaid: FROM_API,
  flagTooMuch: FROM_API,
  flagTooMuchSaid: FROM_API,
  flagNotEnough: FROM_API,
  flagNotEnoughSaid: FROM_API,
  cohortClimate: FROM_API,
  cohortClimateSaid: FROM_API,
  cohortEveryone: FROM_API,
  cohortEveryoneSaid: FROM_API,
  worksAt: FROM_API,
  worksAtSaid: FROM_API,
  noVerdicts: FROM_API,
  noVerdictsSaid: FROM_API,
  coldRuns: FROM_API,
  warmRuns: FROM_API,
  skipPiece: FROM_API,
  air: FROM_API,
  confident: FROM_API,
  confidentSaid: FROM_API,
  probable: FROM_API,
  probableSaid: FROM_API,
  probableAllRuns: FROM_API,
  probableAllRunsSaid: FROM_API,
  borrowed: FROM_API,
  borrowedFromRunners: FROM_API,
  borrowedNoVerdicts: FROM_API,
  borrowedFromCloset: FROM_API,
  sourceClimate: FROM_API,
  sourceOthers: FROM_API,
  bestGuess: FROM_API,
  bestGuessBody: FROM_API,
  untilFirstCall: FROM_API,
  moreVerdictOne: FROM_API,
  moreVerdictMany: FROM_API,
  wearThis: FROM_API,
  probablyWear: FROM_API,
  whyNotQuestion: FROM_API,
  answerFlagged: FROM_API,
  answerLeftOut: FROM_API,
  answerLeftOutNoRuns: FROM_API,
  answerRanked: FROM_API,
  answerRankedNoForecast: FROM_API,
  answerDialedOnly: FROM_API,
  answerDialedBoth: FROM_API,

  noForecast: HELD,
  noForecastBody: HELD,
  noPlaceBody: {
    from: "nowhere",
    why: "it needs to know the runner has no place, which `GET /v1/call` does not say",
  },
  whyNot: HELD,
  noneCounted: HELD,
  whyNotOne: HELD,
  whyNotMany: HELD,
  more: { from: "app", heldIn: "moreWords" },
  verdictsCounted: { from: "app", heldIn: "countedWords" },
  coverage: HELD,
  noneYet: HELD,
  runnersTitle: HELD,
  runnersDialed: { from: "app", heldIn: "runnersWords" },
  lastThreeDays: { from: "app", heldIn: "runnersWords" },
  lastTwoWeeks: { from: "app", heldIn: "runnersWords" },
  title: HELD,
  effort: HELD,
  effortLine: { from: "app", heldIn: "effortLineWords" },
  logRun: { from: "nowhere", why: "the button is the shell's, with its own word" },
  today: { from: "app", heldIn: "dayWords" },
  tomorrow: { from: "app", heldIn: "dayWords" },
  sheetTitle: HELD,
  day: HELD,
  time: HELD,
  now: HELD,
  usual: HELD,
  otherTime: HELD,
  todayOnly: HELD,
  pick: { from: "nowhere", why: "the time picker is the system's" },
  showHour: HELD,
} as const satisfies Readonly<Record<WordKey, WordSource>>;
