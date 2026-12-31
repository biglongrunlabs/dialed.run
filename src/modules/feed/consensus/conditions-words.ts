import type { Units } from "../../../lib/contracts";
import { measuredLine } from "../../../lib/contracts/measures";
import { formatTemp, precipWord } from "../../../lib/contracts/temperature";
import type { ConsensusBand, WindowDays } from "./consensus";

/**
 * What was matched, in words: `44° and damp`. The viewer's own feels-like,
 * because the eyebrow already says FEELS and gives the band.
 */
export function matchedConditions(band: ConsensusBand, units: Units): string {
  return `${formatTemp(band.feelsC, units.temp)} and ${precipWord()[band.precip]}`;
}

/**
 * The same, in the app's drawn feels-like form: `feels 36° damp` (D-212),
 * as the kit picker's chip says it. E1's compact line speaks this way
 * (R65·383).
 */
export function feelsConditions(band: ConsensusBand, units: Units): string {
  return measuredLine(
    [
      [
        { kind: "temp", tempC: band.feelsC, feels: "feels" },
        { kind: "word", word: precipWord()[band.precip] },
      ],
    ],
    units,
  ).shown;
}

/**
 * The eyebrow as it is said: drawn with the range in brackets, said in
 * words (round 53 #162.3), because "38–46°" is read as a dash, a minus or
 * nothing.
 */
export function sameConditionsSaid(
  band: ConsensusBand,
  windowDays: WindowDays | undefined,
  units: Units,
): string {
  return measuredLine(
    [
      [{ kind: "word", word: "Same conditions" }],
      [{ kind: "range", minC: band.minC, maxC: band.maxC, feels: "feels" }],
      [{ kind: "word", word: precipWord()[band.precip] }],
      ...(windowDays === undefined
        ? []
        : [[{ kind: "word", word: `${String(windowDays)} days` } as const]]),
    ],
    units,
  ).said;
}
