import { climateBandSchema } from "../closet";
import type { ClimateBand } from "../closet";
import type { ClimateNormals, ClimatePlace } from "../../lib/contracts";

/**
 * The band from latitude alone: **the fallback** `resolveClimateBand`
 * uses when it cannot get measured normals, because onboarding must not
 * block on a third party (law 5).
 *
 * It cannot see a maritime climate at a cold latitude (Reykjavík) or
 * altitude (Denver), and is wrong for four of the six cities in the table
 * below. The band only *orders* the list, so a wrong one costs a scroll,
 * not a garment.
 *
 * `Math.abs` because the southern hemisphere is symmetric: Wellington at
 * −41 is the same band as Toronto at +43.
 */
const COLD_FROM_DEGREES = 40;
const MILD_FROM_DEGREES = 30;

export function climateBandFor(lat: number): ClimateBand {
  const distanceFromEquator = Math.abs(lat);
  if (distanceFromEquator >= COLD_FROM_DEGREES) return "cold";
  if (distanceFromEquator >= MILD_FROM_DEGREES) return "mild";
  return "hot";
}

/**
 * The band when there is no latitude to go on: no location was given, or
 * a typed label could not be looked up. `mild`, because it is wrong by
 * the least in both directions.
 */
export const BAND_WITHOUT_LOCATION: ClimateBand =
  climateBandSchema.parse("mild");

/**
 * The band from measured normals.
 *
 * **Thresholds are set against measured normals, not chosen for roundness.**
 * Visual Crossing's `include=stats`, °C, probed 2026-09-11 (Omaha
 * 2026-09-16):
 *
 * | place       | winter mean low | summer mean high | band |
 * | ----------- | --------------: | ---------------: | ---- |
 * | Minneapolis |          −12.1  |            28.7  | cold |
 * | Denver      |           −8.0  |            31.0  | cold |
 * | Omaha       |           −7.7  |            31.3  | cold |
 * | Reykjavík   |           −2.8  |            14.0  | mild |
 * | Seattle     |            1.3  |            24.1  | mild |
 * | Phoenix     |            6.5  |            42.0  | hot  |
 *
 * Both ends of the year are read, never averaged: a mean would call Omaha
 * mild. **Cold is asked first, so it wins when a place is both**: −8
 * needs equipment, while 31 needs a tee the runner already owns.
 */
const COLD_WINTER_LOW_C = -5;
const HOT_SUMMER_HIGH_C = 32;

export function bandFromNormals(normals: ClimateNormals): ClimateBand {
  if (normals.winterLowC <= COLD_WINTER_LOW_C) return "cold";
  if (normals.summerHighC >= HOT_SUMMER_HIGH_C) return "hot";
  return "mild";
}

/**
 * The band for a place: from measured normals, or from what the place
 * itself says when they cannot be had, since onboarding must not block on
 * a third party (law 5).
 *
 * **A typed label has no latitude to fall back to** (R-59), so it gets
 * the band a runner with no location gets, not a guess parsed out of
 * their text.
 */
export async function resolveClimateBand(
  place: ClimatePlace,
  normalsFor: (place: ClimatePlace) => Promise<ClimateNormals>,
): Promise<ClimateBand> {
  try {
    return bandFromNormals(await normalsFor(place));
  } catch {
    return place.kind === "coordinates"
      ? climateBandFor(place.lat)
      : BAND_WITHOUT_LOCATION;
  }
}
