import { z } from "zod";

import { roundCoordinate } from "../coords";
import { latitudeSchema, longitudeSchema } from "./garments";
import type { ResolvedPlace } from "./weather";

/**
 * The typed city's contract, shared by the field that asks (`ui/CityFinder`)
 * and onboarding's `lookUpCityFn`. In `lib/` because `ui/` never imports a
 * module.
 */

/**
 * A city's name in parts. The region is absent where the city has none, or
 * where it is the city's own name.
 */
export interface CityParts {
  readonly city: string;
  readonly region: string | undefined;
  readonly country: string;
}

export type FoundCity = ResolvedPlace & { parts: CityParts };

/**
 * A city Find offers: a city found, and the stamp Use this hands back so
 * the place is saved as Find named it.
 */
export type FoundPlace = FoundCity & { stamp: string };

/**
 * What Find came to:
 *
 * - `found`: one to five cities, in Find's order; `hasMore` when a sixth
 *   matched too;
 * - `not-found`: a field message, since the fix is in the field;
 * - `unavailable`: the lookup itself failed, the `NOT FOUND YET` band.
 */
export type CityLookup =
  | {
      kind: "found";
      places: readonly [FoundPlace, ...FoundPlace[]];
      hasMore: boolean;
    }
  | { kind: "not-found" }
  | { kind: "unavailable" };

/**
 * What Find sends, and the one field message it can fail with before it
 * asks. Error copy lives in the schema (§Forms & failure), so the field
 * and the server read the same sentence.
 *
 * `timeZone` is the browser's (`Intl`'s), so the cities in it come first
 * (Design 410); absent, Find orders by population alone. It is only
 * compared with each city's zone, never kept.
 */
export function cityLookupInput() {
  return z.object({
    label: z
      .string()
      .trim()
      .min(1, { error: "Type the city you run in." })
      .max(120, { error: "Type just the city and its state or country." }),
    timeZone: z.string().max(64).optional(),
  });
}

/**
 * Quotes what was typed, so the runner can see the typo.
 */
export function cityNotFound(label: string): string {
  return `We couldn't find "${label}". Check the spelling, or try a nearby city.`;
}

/**
 * A profile's coordinates, rounded as they are parsed: the point is often
 * home, and nothing needs more than `lib/coords`' two places. Both writers
 * of the place parse through this, so neither stores a finer one.
 */
export function profileLatitude() {
  return latitudeSchema().transform(roundCoordinate);
}
export function profileLongitude() {
  return longitudeSchema().transform(roundCoordinate);
}

/**
 * Find's stamp on a place, as Use this hands it back: hex, bounded, and
 * checked by the place writers rather than here.
 */
export function placeStampSchema() {
  return z.string().max(64);
}

/**
 * What Your conditions' Use this sends: a place Find found, under Find's
 * name for it, with its stamp. O1 sends its own (`calibrationInput`).
 */
export function placeInput() {
  return z.object({
    cityLabel: z.string().trim().min(1).max(200),
    lat: profileLatitude(),
    lng: profileLongitude(),
    stamp: placeStampSchema(),
  });
}
export type Place = z.infer<ReturnType<typeof placeInput>>;
