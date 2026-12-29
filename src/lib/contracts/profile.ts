/**
 * Onboarding and profile: a section of the shared contracts, re-exported
 * whole by `../contracts.ts`.
 */
import { z } from "zod";

import { ulidSchema } from "../ids";
import { listUpTo, textUpTo } from "../sized";

/** UI: +2 "always freezing" … −2 "sweating in a t-shirt at 40°".
 *  Degree mapping (code, not DB): level × 2.2 °C. */
export function thermalLevelSchema() {
  return z
    .number({
      // Error copy lives in the schema (§Forms & failure), and this one is
      // load-bearing: O1 submits `Number(undefined)` when nobody has picked,
      // so without a message a runner who taps straight past the question is
      // told "expected number, received nan".
      error: "Pick the one that sounds most like you.",
    })
    .int()
    .min(-2)
    .max(2);
}

/**
 * Positive means runs cold: +2 is "Always freezing", someone who needs more
 * clothes than the table suggests, and −2 the opposite. It reads backwards
 * to about half of people, so it is written once.
 */
/**
What one step of the thermal scale is worth, in °C.
*/
export const THERMAL_LEVEL_C = 2.2;

/**
 * The five answers. `words` is how O1 offers each one, and `short` is how
 * Settings' How you run row says it mid-sentence: "Currently {short},
 * {offset} offset" (U1 draws "Currently average"; the other four are the
 * owner's, 2026-11-28, design 294).
 *
 * The warm end names a temperature, so it is stored as one (`atTempC`)
 * and drawn in the runner's unit by `thermalAnswer` in `measures.ts`:
 * "at 40°", and "at 4°" for a runner on Celsius (owner, 2026-12-05,
 * #1581), who read the fixed "40°" as 40°C. 4.4°C is what `formatTemp`
 * draws back as 40°F. Not `label`, so nothing can draw the words without
 * the temperature.
 */
export const thermalScale = [
  {
    value: 2,
    token: "always_freezing",
    words: "Always freezing",
    short: "very cold",
  },
  {
    value: 1,
    token: "little_cold",
    words: "Run a little cold",
    short: "a little cold",
  },
  { value: 0, token: "average", words: "About average", short: "average" },
  {
    value: -1,
    token: "little_warm",
    words: "Run a little warm",
    short: "a little warm",
  },
  {
    value: -2,
    token: "sweating_at_40",
    words: "Sweating in a t-shirt at",
    atTempC: 4.4,
    short: "very warm",
  },
] as const;
export type ThermalAnswer = (typeof thermalScale)[number];
export type ThermalLevel = ThermalAnswer["value"];

/**
 * The units a person reads their own data in. Display only: the contract
 * stores SI regardless (`temp_c`, `distance_m`). `unit-contract.test.ts`
 * pins both against the columns.
 */
export function tempUnitSchema() {
  return z.enum(["f", "c"]);
}
export type TempUnit = z.infer<ReturnType<typeof tempUnitSchema>>;

export function distanceUnitSchema() {
  return z.enum(["mi", "km"]);
}
export type DistanceUnit = z.infer<ReturnType<typeof distanceUnitSchema>>;

/**
 * U1 › Display › Theme (R48·133): follow the system, or pin one ground.
 * `system` is a choice and not an absence — T3, "back to following the
 * system has to be a choice you can make, not a state you fall into" — so
 * it is stored, and it is the column's default. The column reads its
 * values from this tuple (`db/schema-core.ts`), and the schema is built on it.
 */
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export function themeChoiceSchema() {
  return z.enum(THEME_CHOICES);
}
export type ThemeChoice = z.infer<ReturnType<typeof themeChoiceSchema>>;

/**
 * What the app shows when a person has not chosen. O1 offers a guess from
 * the locale (`onboarding/units-from-locale.ts`), and this is what it falls
 * back to, and what a viewer with no profile reads.
 */
export interface Units {
  temp: TempUnit;
  distance: DistanceUnit;
}

export function defaultUnits(): Readonly<Units> {
  return { temp: "f", distance: "mi" };
}
export const CALL_VERDICT_THRESHOLD = 15;

/**
 * How soon a runner's runs leave the guides once totals are off, as copy
 * says it. The privacy policy promises the same (`test/account/legal.test.ts`).
 */
export function guidesRebuiltWithin() {
  return "within a month";
}

/**
 * How many verdicts in one 5°C band before the ladder calls it covered:
 * `CALL_VERDICT_THRESHOLD`'s 15 over the five bands a runner's year
 * typically spans. The owner may want to move it.
 */
export const BAND_COVERED_VERDICTS = 3;

/**
How well a count of verdicts knows something: ordinal, all to none, in
that order. A list so Closet C's filter can parse a level from a URL.
*/
export const verdictCoverages = ["covered", "partial", "unknown"] as const;
export type VerdictCoverage = (typeof verdictCoverages)[number];

/**
 * The ladder's rule for a count: `BAND_COVERED_VERDICTS` or more is
 * covered, fewer but at least one is partial, none is unknown.
 *
 * One rule, two readers. The profile ladder counts the verdicts in a
 * temperature band; Closet C's COVERAGE filter counts the verdicts on a
 * garment (R-94, owner 2026-11-05: same threshold as the ladder), and
 * calls the bottom level "untested" on screen.
 */
export function coverageOfVerdicts(verdicts: number): VerdictCoverage {
  if (verdicts >= BAND_COVERED_VERDICTS) return "covered";
  return verdicts > 0 ? "partial" : "unknown";
}

/**
 * What O3 sends back: the keys a runner tapped.
 *
 * Here rather than in `closet/tap-list.ts` because the form needs the same
 * schema object the server validates with, and a component importing the
 * closet's barrel would ship drizzle to the browser with nothing failing.
 *
 * The two bounds say only how much one press may send. They are not the tap
 * list's length: `addFromTapList` dedupes and skips unknown keys, so a
 * padded payload creates nothing.
 */
const TAP_KEYS_MAX = 1000;
const TAP_KEY_MAX = 64;

export function tapListSelectionSchema() {
  return z.object({
    // The message is what a zero-tap "Next" says, and it names the way out:
    // O3 is skippable, and design's rule is that Next is live from the first
    // tap. A `disabled` button is how that is usually drawn and is forbidden
    // by §Forms & failure — it drops focus and announces nothing — so the
    // sentence does the job the grey button was drawn to do, out loud.
    keys: listUpTo(textUpTo(TAP_KEY_MAX), TAP_KEYS_MAX).min(1, {
      error: "Tap what you own, or skip for now.",
    }),
    // One per press (law 8b; #1407, design 325), each tapped piece keyed by
    // it and its own tap key, so a late copy makes no piece twice.
    idempotencyKey: ulidSchema,
  });
}
export type TapListSelection = z.infer<
  ReturnType<typeof tapListSelectionSchema>
>;
