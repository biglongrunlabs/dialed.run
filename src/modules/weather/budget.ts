/**
 * Each runner's daily budget of weather-provider calls (SA-M13, SA-M27): a
 * climate-normals read's requests, a run's hour, a zone lookup, a forecast,
 * each counted before it reaches the provider, whoever asks (the runner, or
 * the hourly cron for them). Kept in `rate_limits` as kind
 * `weather-runner`, keyed by the runner's id.
 *
 * Past the budget the call is not made, and the caller degrades as it does
 * when the provider is down (law 5): the starter list falls back to
 * latitude, a run stays pending for the retry.
 */
import { coreDb } from "../../env";
import { countWithin, Uncounted, type Receipt } from "../ops/limits";

/**
How many provider calls one runner's requests may cause in a day (owner, 2026-11-16).
*/
export const WEATHER_CALLS_PER_DAY = 60;

const DAY_S = 24 * 60 * 60;

/**
A provider call refused because the runner's day's budget is spent.
*/
export class WeatherBudgetSpentError extends Error {
  constructor() {
    super("The runner's weather budget for the day is spent");
    this.name = "WeatherBudgetSpentError";
  }
}

/**
What the provider takes for each request it makes (`weatherProvider`).
*/
export type WeatherReceipt = Receipt<"weather-runner">;

/**
 * Spend one call and hand back its receipt, or throw
 * `WeatherBudgetSpentError`: what a provider call site runs first.
 */
export type SpendWeatherCall = () => Promise<WeatherReceipt>;

export function runnerWeatherBudget(userId: string): SpendWeatherCall {
  return async () => {
    const receipt = await countWithin(
      coreDb(),
      "weather-runner",
      userId,
      WEATHER_CALLS_PER_DAY,
      DAY_S,
    );
    if (receipt === undefined) throw new WeatherBudgetSpentError();
    return receipt;
  };
}

/**
For a call no runner caused: nothing to count.
*/
export const spendNothing: SpendWeatherCall = () =>
  Promise.resolve(new Uncounted("cron"));

/**
Whether an error is a spent budget, rather than the provider failing.
*/
export function isWeatherBudgetSpent(error: unknown): boolean {
  return error instanceof WeatherBudgetSpentError;
}
