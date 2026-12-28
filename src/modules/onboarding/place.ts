import type {
  CityLookup,
  FoundCity,
  FoundPlace,
} from "../../lib/contracts/city-lookup";
import type { ResolvedPlace } from "../../lib/contracts";
import { roundCoordinate } from "../../lib/coords";

/**
 * The typed city, found before it is used (#967): Find offers the cities it
 * could be, and nothing is saved until the runner presses Use this on one. The
 * finder is handed in so this is testable without the database.
 */

/**
 * The shape of `modules/weather`'s `findCities`: the cities a label names,
 * in the order Find offers them, and whether more matched than it gives.
 */
export type CityFinder = (
  label: string,
  timeZone: string | undefined,
) => Promise<{
  readonly cities: readonly FoundCity[];
  readonly hasMore: boolean;
}>;

/**
 * Finds the cities once, and reports a failure rather than swallowing it
 * (laws 6 and 7): the runner sees the `NOT FOUND YET` band and can try
 * again, and Sentry hears why.
 *
 * Each city found carries its name as Find shows it, the answer to "which
 * Portland?" that the runner confirms, and what is saved, with a stamp
 * over that name and place.
 */
export async function lookUpCity({
  label,
  timeZone,
  finder,
  stamp,
  report,
  userId,
}: Readonly<{
  label: string;
  timeZone: string | undefined;
  finder: CityFinder;
  stamp: (place: ResolvedPlace) => Promise<string>;
  report: (error: unknown, context: Record<string, string>) => void;
  userId: string;
}>): Promise<CityLookup> {
  try {
    const { cities, hasMore } = await finder(label, timeZone);
    const [first, ...rest] = await Promise.all(
      cities.map((found) => stamped(found, stamp)),
    );
    return first === undefined
      ? { kind: "not-found" }
      : { kind: "found", places: [first, ...rest], hasMore };
  } catch (error: unknown) {
    // Context to act on, never the label: a typed place is the runner's
    // own words about where they live.
    report(error, { surface: "onboarding.lookUpCity", userId });
    return { kind: "unavailable" };
  }
}

/**
 * A city found, rounded as a profile's coordinates are, so the stamp
 * names the place exactly as the writers will parse it.
 */
async function stamped(
  found: FoundCity,
  stamp: (place: ResolvedPlace) => Promise<string>,
): Promise<FoundPlace> {
  const place = {
    address: found.address,
    lat: roundCoordinate(found.lat),
    lng: roundCoordinate(found.lng),
  };
  return { ...place, parts: found.parts, stamp: await stamp(place) };
}
