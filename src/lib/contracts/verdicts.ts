/**
 * Verdicts: one section of the shared contracts, re-exported whole by
 * `../contracts.ts`.
 */
import { z } from "zod";

/**
 * The sentence is here so every screen can refuse a missing verdict with a
 * reason: a `disabled` submit button drops focus and says nothing.
 */
export function verdictSchema() {
  return z.number({ error: "Say how the kit felt." }).int().min(-2).max(2);
}

/**
 * The verdict scale, once. Coldest to warmest: the order the A3 choices render
 * in, so no screen keeps its own array. `value` is what is stored, and `label`
 * is the only user-facing wording.
 */
export const verdictScale = [
  { value: -2, token: "way_cold", label: "Way cold" },
  { value: -1, token: "bit_cold", label: "A bit cold" },
  { value: 0, token: "dialed", label: "Dialed" },
  { value: 1, token: "bit_warm", label: "A bit warm" },
  { value: 2, token: "way_warm", label: "Way warm" },
] as const;
export type VerdictValue = (typeof verdictScale)[number]["value"];

/**
User-facing wording for a stored verdict; `undefined` if out of range or
if there is no verdict to word.
*/
export function verdictLabel(value: number | undefined): string | undefined {
  return verdictScale.find((entry) => entry.value === value)?.label;
}
export function itemFlagSchema() {
  return z.enum(["too_much", "not_enough"]);
}
export const entryTags = [
  "cold_first_mile",
  "cold_throughout",
  "overheated_late",
  "sleeves_damp",
  "chafed",
  "perfect_warmup",
  "wind_cut_through",
  "hands_cold",
  "hands_sweaty",
] as const;
export function entryTagSchema() {
  return z.enum(entryTags);
}
