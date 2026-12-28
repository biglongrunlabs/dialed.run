import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../db/schema-core";
import type { ClimateNormals, ClimatePlace } from "../../lib/contracts";
import { TAP_LIST_FOLD, tapListFor } from "../closet";
import type { TapListEntry } from "../closet";
import { BAND_WITHOUT_LOCATION, resolveClimateBand } from "./climate";

export interface StarterList {
  /**
  The whole table, in this runner's band order. Never a subset.
  */
  entries: readonly TapListEntry[];
  /**
  How many rows O3 shows before the disclosure.
  */
  fold: number;
}

/**
 * The normals read a request may make (SA-M27): `normalsFor` when the
 * runner's own browsing caused the request (`isFirstPartyRequest`), and
 * otherwise one that refuses without asking, so a page another site sent
 * the runner to gets the latitude ordering and no provider call.
 */
export function normalsForRequest(
  isFirstParty: boolean,
  normalsFor: (place: ClimatePlace) => Promise<ClimateNormals>,
): (place: ClimatePlace) => Promise<ClimateNormals> {
  return isFirstParty
    ? normalsFor
    : () =>
        Promise.reject(
          new Error("Normals are read only on a first-party request"),
        );
}

/**
 * What O3 is handed: one list, ordered for where this runner runs. The band
 * decides position and never removes a row, so a bad band costs a scroll, not a
 * garment.
 *
 * Ordered here, server-side, because `tapListFor` is behind `modules/closet`'s
 * barrel, which reaches `db/schema`: a component importing it would ship
 * drizzle to the browser.
 *
 * `normalsFor` is a parameter so a test needs no provider and can make it
 * reject.
 */
export async function starterList(
  db: DrizzleD1Database,
  userId: string,
  normalsFor: (place: ClimatePlace) => Promise<ClimateNormals>,
): Promise<StarterList> {
  const band = await bandFor(db, userId, normalsFor);
  return { entries: tapListFor(band), fold: TAP_LIST_FOLD };
}

/**
 * The band for the place the runner gave: its coordinates, else its label, else
 * the mild ordering with no lookup. O1's location step is refusable, so no
 * coordinates is an ordinary outcome, not an error.
 *
 * Neither place writer accepts a label without coordinates, so the label is
 * only a fallback for a row that has one.
 */
async function bandFor(
  db: DrizzleD1Database,
  userId: string,
  normalsFor: (place: ClimatePlace) => Promise<ClimateNormals>,
) {
  // `firstRowWhere` in `lib/sql/keyed-read` reads whole rows. A version taking
  // a column map does not typecheck: drizzle infers the row type for a literal
  // map, and widens a generic one to a union that includes the query builder.
  //
  // fallow-ignore-next-line code-duplication -- the query is the same read as feed/conditions/units.ts's, and the extraction that would merge them does not typecheck (see above); what differs after it is the part that matters, since "no location" and "no unit preference" are different facts with different right answers
  const [row] = await db
    .select({
      lat: userProfiles.lat,
      lng: userProfiles.lng,
      cityLabel: userProfiles.cityLabel,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  if (row === undefined) return BAND_WITHOUT_LOCATION;
  // `typeof`, since `unicorn/no-null` rules out comparing with `null`. Both
  // halves, because `calibrationInput` takes `lat` and `lng` independently and
  // half a coordinate is not a place.
  const { lat, lng, cityLabel } = row;
  if (typeof lat === "number" && typeof lng === "number") {
    return resolveClimateBand({ kind: "coordinates", lat, lng }, normalsFor);
  }
  // No emptiness check: `calibrationInput` trims and requires a character,
  // so a stored label is never "", and a guard for it would be a branch no
  // row can reach.
  if (typeof cityLabel === "string") {
    return resolveClimateBand({ kind: "label", label: cityLabel }, normalsFor);
  }
  return BAND_WITHOUT_LOCATION;
}
