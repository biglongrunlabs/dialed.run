/**
 * Seasonal normals, for choosing a starter wardrobe (O3).
 *
 * **Uncached, deliberately.** `weather_observations` is a cache of *hours*,
 * and normals are not an hour. Cost is held by the runner's day's budget
 * (`./budget`) and by asking only on a request the app's own page started;
 * `resolveClimateBand` degrades when the provider does not answer (law 5).
 */
import type { ClimateNormals, ClimatePlace } from "../../lib/contracts";
import type { SpendWeatherCall } from "./budget";
import { runnerWeatherBudget } from "./budget";
import { NORMALS_REQUESTS, weatherProvider } from "./provider";

export async function climateNormals(
  place: ClimatePlace,
  spend: SpendWeatherCall,
): Promise<ClimateNormals> {
  // One count for each request the read makes upstream.
  const receipts = await Promise.all(
    Array.from({ length: NORMALS_REQUESTS }, () => spend()),
  );
  return weatherProvider().climateNormals(receipts, place);
}

/**
A runner's normals read, counted against their day's budget (SA-M27).
*/
export function climateNormalsFor(
  userId: string,
): (place: ClimatePlace) => Promise<ClimateNormals> {
  const spend = runnerWeatherBudget(userId);
  return (place) => climateNormals(place, spend);
}
