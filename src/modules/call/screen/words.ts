/**
 * The Call screen's words that are put together: a clock, a line of parts,
 * a count. Every string is `call/evidence`'s table's (`words`).
 */
import {
  type Effort,
  effortWords,
  type TempUnit,
} from "../../../lib/contracts";
import { differenceForms } from "../../../lib/contracts/measures";
import { EFFORT_WARMTH_C } from "../scorer";
import type { WindowDays } from "../../feed/consensus";
import type { CallDay } from "../ask";
import { fill, words } from "../evidence";
import type { RunnersMatched } from "./view";

/**
366.4: the hour sheet's two days.
*/
export const DAY_WORDS: Readonly<Record<CallDay, string>> = {
  today: words.today.text,
  tomorrow: words.tomorrow.text,
};

/**
 * A quarter hour on the runner's clock as the boards draw it: "06:15" is
 * "6:15 AM", "13:00" is "1:00 PM", "00:00" is "12:00 AM". " UTC" follows
 * it while the runner's zone is unknown, as every clock in the app marks
 * a UTC time (`lib/dates`).
 */
export function clockWords(at: string, isUtc: boolean): string {
  const hours = Number(at.slice(0, 2));
  const minutes = at.slice(3);
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  const half = hours < 12 ? "AM" : "PM";
  const clock = `${String(twelve)}:${minutes} ${half}`;
  return isUtc ? `${clock} UTC` : clock;
}

/**
 * The day pill's words (366.4): "TOMORROW · 6:15 AM", said with a comma.
 */
export function pillWords(
  day: CallDay,
  at: string,
  isUtc: boolean,
): { shown: string; said: string } {
  const clock = clockWords(at, isUtc);
  return {
    shown: `${DAY_WORDS[day]} · ${clock}`,
    said: `${DAY_WORDS[day]}, ${clock}`,
  };
}

/**
 * The hour line over the verb: the pill's words and the effort,
 * "TOMORROW · 6:15 AM · EASY".
 */
export function whenWords(
  day: CallDay,
  at: string,
  isUtc: boolean,
  effort: Effort,
): { shown: string; said: string } {
  const pill = pillWords(day, at, isUtc);
  return {
    shown: `${pill.shown} · ${effortWords[effort]}`,
    said: `${pill.said}, ${effortWords[effort].toLowerCase()}`,
  };
}

/**
 * 366.2's line, in the runner's unit (366.4): the effort table's workout
 * step said of runs, "about 9°" in Fahrenheit and "about 5°" in Celsius.
 */
export function effortLineWords(unit: TempUnit): {
  shown: string;
  said: string;
} {
  const step = differenceForms(EFFORT_WARMTH_C.workout, unit);
  return {
    shown: fill("effortLine", { step: step.shown }),
    said: fill("effortLine", { step: step.said }),
  };
}

/**
 * Round 63, 371: the heading's tag, drawn as typed and said with the
 * comma that voices the break before the verb, so the h1 is heard
 * "Borrowed call, Probably wear". The said form adds no word.
 */
export function tagWords(text: string): { shown: string; said: string } {
  return { shown: text, said: `${text},` };
}

/**
 * 365: the words of "N more" (no mark since Round 63, 370), drawn as the board draws them and said
 * with their subject (the owner, 2026-11-27): "2 more why-nots", "1 more
 * why-not".
 */
export function moreWords(count: number): { shown: string; said: string } {
  const shown = fill("more", { count: String(count) });
  const subject = count === 1 ? words.whyNotOne.text : words.whyNotMany.text;
  return { shown, said: `${shown} ${subject}` };
}

/**
 * 362: the meter's reading, "0 of 15 verdicts counted".
 */
export function countedWords(counted: number, threshold: number): string {
  return fill("verdictsCounted", {
    counted: String(counted),
    threshold: String(threshold),
  });
}

/**
 * The window a match widened to, as 367.4's line names it: the first
 * look, or the one widening.
 */
const WINDOW_WORDS: Readonly<Record<WindowDays, string>> = {
  3: words.lastThreeDays.text,
  14: words.lastTwoWeeks.text,
};

/**
 * 367.4's line: "4 OF 7 DIALED · LAST 3 DAYS", said with a comma.
 */
export function runnersWords(runners: RunnersMatched): {
  shown: string;
  said: string;
} {
  const dialed = fill("runnersDialed", {
    dialed: String(runners.dialed),
    runners: String(runners.runners),
  });
  const window = WINDOW_WORDS[runners.windowDays];
  return {
    shown: `${dialed} · ${window}`,
    said: `${dialed}, ${window.toLowerCase()}`,
  };
}
