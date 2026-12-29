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

export const DAY_WORDS: Readonly<Record<CallDay, string>> = {
  today: words.today.text,
  tomorrow: words.tomorrow.text,
};

/**
 * A quarter hour on the runner's clock as the boards draw it: "06:15" is "6:15
 * AM", "00:00" is "12:00 AM". " UTC" follows it while the runner's zone is UTC
 * or unknown.
 */
export function clockWords(at: string, isUtc: boolean): string {
  const hours = Number(at.slice(0, 2));
  const minutes = at.slice(3);
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  const half = hours < 12 ? "AM" : "PM";
  const clock = `${String(twelve)}:${minutes} ${half}`;
  return isUtc ? `${clock} UTC` : clock;
}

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

export function whenWords(
  day: CallDay,
  at: string,
  isUtc: boolean,
  effort: Effort,
): { shown: string; said: string } {
  const pill = pillWords(day, at, isUtc);
  return {
    shown: `${pill.shown} · ${effortWords()[effort]}`,
    said: `${pill.said}, ${effortWords()[effort].toLowerCase()}`,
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
 * "N more", said with its subject: "2 more why-nots".
 */
export function moreWords(count: number): { shown: string; said: string } {
  const shown = fill("more", { count: String(count) });
  const subject = count === 1 ? words.whyNotOne.text : words.whyNotMany.text;
  return { shown, said: `${shown} ${subject}` };
}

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
