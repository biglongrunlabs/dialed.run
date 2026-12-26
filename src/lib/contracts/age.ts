/**
 * The age gate (D-114): dialed.run is for runners 18 and over, asked at
 * sign-up. Shared by the form and the server's gate
 * (`modules/auth/access-hook.ts`).
 *
 * **The form checks the date's shape, never the age.** The age is the
 * server's decision, and its refusal sets a cookie that holds for a day
 * (`AGE_REFUSED_COOKIE`), so Back and an earlier year does not get through.
 *
 * **Nothing is kept.** The gate reads the date and drops it: no column, no
 * log. An account existing is the record that it passed.
 */
import { z } from "zod";

import { nowSeconds } from "../now";
import { textUpTo } from "../sized";

/**
The youngest a runner may be (owner, 2026-10-09).
*/
export const MINIMUM_AGE = 18;

/**
 * The earliest date the field takes. A year before it is a typo, not a
 * runner, and says so rather than passing as very old.
 */
const EARLIEST_BIRTH_DATE = "1900-01-01";

/**
 * Au2's line under the form (D-71, round 27 #12), and the refusal's words:
 * one sentence, so the page and the server never say different ages.
 */
export const AGE_LINE = `dialed.run is for runners ${String(MINIMUM_AGE)} and over.`;

export const AGE_COPY = {
  missing: "Enter your date of birth.",
  invalid: "Enter a real date.",
  year: "Check the year.",
  refused: AGE_LINE,
} as const;

/**
 * A date in UTC as `YYYY-MM-DD`, from epoch seconds. Not the runner's zone:
 * a birthday a few hours out is not worth asking for one.
 */
export function isoDayOf(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().slice(0, 10);
}

/**
 * Both dates are `YYYY-MM-DD`, so comparing them as strings is exact. A
 * 29 February birth passes on 1 March in a year with no 29th.
 */
export function isOldEnough(birthDate: string, today: string): boolean {
  const year = Number(birthDate.slice(0, 4)) + MINIMUM_AGE;
  return `${String(year)}${birthDate.slice(4)}` <= today;
}

const DAY_LENGTH = 10;

/**
 * The field, as Au2 and the server parse it: a real calendar date, from
 * 1900 to today. Its age is not checked here (see the module comment).
 */
export const birthDateField = textUpTo(DAY_LENGTH, AGE_COPY.invalid)
  .min(1, AGE_COPY.missing)
  .pipe(z.iso.date({ error: AGE_COPY.invalid, abort: true }))
  .refine(
    (date) => date >= EARLIEST_BIRTH_DATE && date <= isoDayOf(nowSeconds()),
    AGE_COPY.year,
  );

/**
 * The header sign-up carries the date in, beside the invite code
 * (`ACCESS_HEADERS`) and for the same reason: Better Auth's body is its own.
 */
export const BIRTH_DATE_HEADER = "x-birth-date";

/**
The codes the gate's refusals carry, which Au2 reads to place each one.
*/
export const AGE_CODES = {
  missing: "AGE_MISSING",
  refused: "AGE_REFUSED",
} as const;

/**
 * While it is present the gate refuses whatever date is typed. A day, so a
 * mistyped year does not shut a runner out for long. `__Host-`: only this
 * host can set it.
 */
export const AGE_REFUSED_COOKIE = "__Host-dialed_age_refused";
export const AGE_REFUSED_SECONDS = 24 * 60 * 60;
