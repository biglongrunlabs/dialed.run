/**
 * Weather's public API. Only this module may touch `dialed-weather`'s
 * tables (docs/architecture.md), so others go through here. No export
 * reaches the provider uncounted: each is bound to a runner's budget. A
 * client component must not import this door, which reaches
 * `cloudflare:workers`.
 */
export {
  attachObservation,
  recordManualObservation,
  retryPendingWeather,
} from "./attach";
// Seasonal normals, for onboarding's starter list (O3). See ./normals for
// why this one is not cached.
export { climateNormalsFor } from "./normals";
// The cities a typed place could be.
export { findCities } from "./cities";
// The zone a place is in, for the profile's cached zone (design 142).
export { timeZoneAtFor } from "./zone";
// Each runner's day's budget of provider calls (SA-M13): whether a refusal
// was the budget rather than the provider.
export { isWeatherBudgetSpent } from "./budget";
// The outbox handler for a deleted run's band, which `feed`'s run delete
// owes (C1): this module is the only one that writes `dialed-weather`.
export { manualConditionsHandler } from "./store";
// The account purge's band step (ACC-9), so `account` touches no weather
// table (design 173).
export { forgetManualBands } from "./store";
export { manualReadingsForRuns, observationsForRuns } from "./read";
export { conditionsForRuns } from "./run-conditions";
export type { WeatherReading } from "./read";
// The reading for a place now or an hour to come, from its own cache and
// counted against the runner's budget (design 306), and the hourly sweep
// of the hours that have ended, for `dispatch`'s `weather-retry` step.
export { forecastFor, sweepForecasts } from "./forecast";
export type { ForecastFetch } from "./forecast";
