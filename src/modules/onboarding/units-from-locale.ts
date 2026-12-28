import { defaultUnits } from "../../lib/contracts";
import type { Units } from "../../lib/contracts";

/**
 * The units to offer at O1, guessed from the browser's `Accept-Language`; the
 * form shows them as an editable answer.
 *
 * Read server-side, from the header: O1 renders on the server first, and a
 * default computed after hydration would flash the wrong unit or mismatch.
 *
 * Two lists rather than one `isMetric` flag, because Britain reads Celsius but
 * measures roads and races in miles.
 */

/**
 * The US and its territories only, on purpose. A few small Caribbean and
 * Pacific states also read Fahrenheit, but a wrong guess costs one tap to
 * correct. The territories are listed because they report as their own region.
 */
const FAHRENHEIT_REGIONS = new Set(["US", "PR", "GU", "VI", "AS"]);

/**
 * Miles, and Britain is the reason this is not the same list.
 *
 * Myanmar and Liberia are the other two non-metric road systems.
 */
const MILES_REGIONS = new Set(["US", "PR", "GU", "VI", "AS", "GB", "MM", "LR"]);

export function unitsFromLocale(
  acceptLanguage: string | null | undefined,
): Units {
  const region = regionOf(acceptLanguage);
  if (region === undefined) return defaultUnits;
  return {
    temp: FAHRENHEIT_REGIONS.has(region) ? "f" : "c",
    distance: MILES_REGIONS.has(region) ? "mi" : "km",
  };
}

/**
 * Everything in `text` before the first `separator`, or all of it.
 * `split(…)[0]` would need a `?.` under `noUncheckedIndexedAccess`, a branch no
 * input can take and no test can kill.
 */
function upTo(text: string, separator: string): string {
  const at = text.indexOf(separator);
  return at === -1 ? text : text.slice(0, at);
}

/**
 * The region subtag of the first language offered, upper-cased. Only the first:
 * the rest are languages this person also reads, not places they live. A bare
 * `en` has no region and lands on `defaultUnits`.
 */
function regionOf(
  acceptLanguage: string | null | undefined,
): string | undefined {
  // A guard rather than `?? ""`, whose literal no test could pin: any nonsense
  // in its place also has no region.
  if (typeof acceptLanguage !== "string") return undefined;
  const tag = upTo(upTo(acceptLanguage, ",").trim(), ";");

  // Anchored at both ends: without `^` or `$` it matches inside a four-letter
  // script, so `en-Latn-US` would read its region as "LATN" and give an
  // American Celsius.
  const region = tag
    .split("-")
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part));
  return region?.toUpperCase();
}
