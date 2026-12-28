import type { VerdictValue } from "../lib/contracts";

/**
 * The colours a chosen verdict wears, in one table so every surface that shows
 * one agrees.
 *
 * **Pink here is the cold hue, not the action colour.** They share a value and
 * there is no separate cold-surface token, so the class is `bg-action`; a cell
 * is pink because it is cold, never because it is the one you picked.
 *
 * Read from the value's sign: both cold steps are pink and both warm steps
 * grey, and position carries the degree.
 */
const COLD = "border-action bg-action text-accent-ink";
const DIALED = "border-teal bg-teal text-accent-ink";
const WARM = "border-quiet bg-quiet text-ground";

export function verdictHue(value: VerdictValue): string {
  if (value < 0) return COLD;
  if (value > 0) return WARM;
  return DIALED;
}

/**
 * A verdict's word in its hue, where it is text rather than a fill. The same
 * sign rule as `verdictHue`, so the two never disagree.
 */
const COLD_TEXT = "font-semibold text-cold-text";
const DIALED_TEXT = "font-semibold text-dialed-text";
const WARM_TEXT = "font-semibold text-quiet";

export function verdictTextHue(value: VerdictValue): string {
  if (value < 0) return COLD_TEXT;
  if (value > 0) return WARM_TEXT;
  return DIALED_TEXT;
}
