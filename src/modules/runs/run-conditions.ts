/**
 * The rules for a run's conditions that a screen shares with the server, so
 * this file imports nothing server-side.
 *
 * **Weather is never typed by a human.** The runner picks one of the app's
 * 5 °C bands and never types a number, and weather that arrived is never
 * editable.
 */
import { z } from "zod";

import { manualSkies } from "../../lib/contracts";
import type { ManualSky, TempUnit } from "../../lib/contracts";
import { bandForms } from "../../lib/contracts/measures";
import { bandFloorOf } from "../../lib/contracts/temperature";
import { textUpTo } from "../../lib/sized";

/**
 * The bands R2b offers, each as its floor in °C: 5 °C steps that together
 * cover −20 °C to 40 °C.
 */
export const SET_CONDITION_BANDS: readonly number[] = Array.from(
  { length: 12 },
  (_, index) => -20 + index * 5,
);

/**
The longest radio value a band has: "-20", a sign and two digits.
*/
const BAND_TEXT_MAX = 3;

const PICK_BAND = "Pick how warm it was.";

/**
 * R2b's pick as the sheet holds it, nothing preselected. A radio's value is
 * text, so the band arrives as the string of its floor and leaves as the
 * number.
 */
export const conditionsPickSchema = z.object({
  bandFloorC: textUpTo(BAND_TEXT_MAX, PICK_BAND)
    .refine((value) => BAND_OPTIONS.includes(value), { error: PICK_BAND })
    .transform(Number),
  sky: z.enum(manualSkies, { error: "Pick the sky." }),
});

export const SKY_WORDS: Readonly<Record<ManualSky, string>> = {
  dry: "Dry",
  damp: "Damp",
  rain: "Rain",
  snow: "Snow",
};

/**
 * A band the runner set, read back as its range in their unit, never as the
 * stored middle.
 */
export function setBandForms(
  storedC: number,
  unit: TempUnit,
): { shown: string; said: string } {
  return bandForms(bandFloorOf(storedC), unit);
}

/**
 * A band the runner set, as one line: `Set · 41–50° · Rain`. No sky for a
 * band set before the sheet asked for one, or read where it isn't carried.
 */
export function setConditionsForms(
  storedC: number,
  sky: ManualSky | undefined,
  unit: TempUnit,
): { shown: string; said: string } {
  const band = setBandForms(storedC, unit);
  if (sky === undefined)
    return { shown: `Set · ${band.shown}`, said: `Set, ${band.said}` };
  const word = SKY_WORDS[sky];
  return {
    shown: `Set · ${band.shown} · ${word}`,
    said: `Set, ${band.said}, ${word.toLowerCase()}`,
  };
}

/**
 * Whether a run shows the provider's reading — what Visual Crossing's
 * licence asks to be credited beside (D-144). A band the runner set in R2b
 * is theirs and owes nobody; no conditions carry nothing to credit.
 */
export function hasProvidersReading(run: {
  conditions: { isSetByYou: boolean } | undefined;
}): boolean {
  return run.conditions !== undefined && !run.conditions.isSetByYou;
}

export const BAND_OPTIONS: readonly string[] = SET_CONDITION_BANDS.map(String);

/**
 * Whether a runner may set this run's conditions: only once the weather gave
 * up on it (`failed`), with or without a place. Weather that arrived is
 * never editable, and a `pending` run is still being asked about.
 */
export function canSetConditions(run: { weatherStatus: string }): boolean {
  return run.weatherStatus === "failed";
}

export function canRetryWeather(run: {
  weatherStatus: string;
  lat: number | null;
  lng: number | null;
}): boolean {
  return canSetConditions(run) && run.lat !== null && run.lng !== null;
}
