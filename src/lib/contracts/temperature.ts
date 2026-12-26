/**
 * Pure temperature and precipitation helpers: no D1, no env, no bindings.
 * Apart from `modules/feed/conditions` so route components can use them: a
 * client-reachable file that value-imports anything touching `env` fails the
 * client build, because `cloudflare:workers` has no client-side shim.
 */

import { THERMAL_LEVEL_C } from "./profile";
import type { TempUnit } from "./profile";

/**
The three precipitation classes, wettest last. The copy of a run's conditions stores one (`run_conditions.precip_class`).
*/
export const PRECIP_LEVELS = ["dry", "damp", "wet"] as const;
export type PrecipClass = (typeof PRECIP_LEVELS)[number];

export function precipClassOf(precipMm: number): PrecipClass {
  if (precipMm <= 0.1) return "dry";
  if (precipMm <= 2.5) return "damp";
  return "wet";
}

/**
 * A precip class in words. The heaviest reads as rain: nothing tells snow from
 * rain yet. One table, so the feed's match and the Call's reading say the same
 * word.
 */
export const PRECIP_WORD: Readonly<Record<PrecipClass, string>> = {
  dry: "dry",
  damp: "damp",
  wet: "rain",
};

/**
5 °C coverage bands: floor of the band containing feelsLikeC.
*/
export function bandFloorC(feelsLikeC: number): number {
  return Math.floor(feelsLikeC / 5) * 5;
}

/**
 * The temperature a chosen band is stored as: its middle. Stored with
 * `source='manual'`, so it never reaches a consensus aggregate — it only
 * dates the run into a band.
 */
export function bandMiddleC(floorC: number): number {
  return floorC + BAND_HALF_WIDTH_C;
}

/**
 * The band a stored middle came from, so a set run reads back as the range the
 * runner picked, "41–50°", and never as a midpoint nobody measured.
 */
export function bandFloorOf(storedC: number): number {
  return storedC - BAND_HALF_WIDTH_C;
}

const BAND_HALF_WIDTH_C = 2.5;

function cToF(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

/**
 * A whole number as a measured value draws it: a minus is U+2212, because in
 * mono a hyphen sits at the wrong height and width. Said forms never come
 * through here: `measures.ts` says "minus".
 */
export function drawnNumber(value: number): string {
  return String(value).replace("-", "\u{2212}");
}

/**
"[38–46°]"-style band text in the user's unit (docs/product.md).
*/
export function bandLabel(bandFloor: number, unit: TempUnit): string {
  return unit === "c"
    ? `${drawnNumber(bandFloor)}–${drawnNumber(bandFloor + 5)}°`
    : `${drawnNumber(cToF(bandFloor))}–${drawnNumber(cToF(bandFloor + 5))}°`;
}

/**
A temperature as the number a reader sees: whole degrees, in their unit.
*/
export function tempInUnit(tempC: number, unit: TempUnit): number {
  return unit === "c" ? Math.round(tempC) : cToF(tempC);
}

/**
 * The way back, for a number a reader set in their own unit (Closet C's
 * WORKS AT). Celsius to one decimal rather than whole: a whole °C is 1.8°F
 * wide, so rounding to it would move a runner's 34° to 33° or 35°. A tenth
 * is 0.18°F, inside the half-degree `tempInUnit` rounds by, so every whole
 * °F comes back as itself.
 */
export function unitToC(value: number, unit: TempUnit): number {
  const tempC = unit === "c" ? value : ((value - 32) * 5) / 9;
  return Math.round(tempC * 10) / 10;
}

export function formatTemp(tempC: number, unit: TempUnit): string {
  return `${drawnNumber(tempInUnit(tempC, unit))}°`;
}

/**
 * The offset a thermal level implies, in the unit asked for.
 *
 * **A temperature difference, so Fahrenheit is ×9/5 and never +32**: +8° would
 * read as +40°. Whole degrees, because the step is itself a round number.
 */
export function thermalOffset(level: number, unit: TempUnit): number {
  const celsius = level * THERMAL_LEVEL_C;
  return Math.round(unit === "f" ? celsius * 1.8 : celsius);
}

/**
 * The offset as O1 and settings print it: `+8°`, `0°`, `−8°`, with U+2212
 * rather than a hyphen. No `+` on zero, which would read as a direction.
 */
export function thermalOffsetLabel(level: number, unit: TempUnit): string {
  const degrees = thermalOffset(level, unit);
  const sign = degrees > 0 ? "+" : "";
  return `${sign}${drawnNumber(degrees)}°`;
}
