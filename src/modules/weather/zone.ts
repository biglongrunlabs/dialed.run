/**
 * The IANA zone a place is in (design 142), for the profile's cached zone:
 * the provider's reading for this moment, read for its zone.
 *
 * **Never written to the observation cache** (D-156). The hour is in
 * progress, so the reading can still be partly forecast, and that cache is
 * shared and never refreshed: it would stand as that hour's weather for
 * good. The cost is one request per lookup, counted against `spend`.
 *
 * Throws what `spend` and the provider throw, for the caller to degrade
 * from. `undefined` when the answer names no zone `Intl` accepts.
 */
import { runnerWeatherBudget } from "./budget";
import type { SpendWeatherCall } from "./budget";
import { weatherProvider } from "./provider";

export async function timeZoneAt(
  lat: number,
  lng: number,
  spend: SpendWeatherCall,
): Promise<string | undefined> {
  const now = await weatherProvider().forecast(
    await spend(),
    lat,
    lng,
    new Date(),
  );
  return now.timeZone;
}

/**
 * A runner's zone lookup, for their place save and for the hourly fill of
 * missing zones, counted against their day's budget (SA-M13).
 */
export function timeZoneAtFor(
  userId: string,
): (lat: number, lng: number) => Promise<string | undefined> {
  const spend = runnerWeatherBudget(userId);
  return (lat, lng) => timeZoneAt(lat, lng, spend);
}
