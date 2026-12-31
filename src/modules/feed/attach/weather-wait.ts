/**
 * How A2 waits for a run's weather: it asks for its context again every
 * `WEATHER_POLL_MS`, for at most `WEATHER_WAIT_MS`. A run just finished waits
 * hours for its weather to settle (D-156), and a screen left open should not
 * ask all that time. The pending line stays when the asking stops.
 */
import type { AttachContext } from "./attach-context";

export const WEATHER_POLL_MS = 10_000;

export const WEATHER_WAIT_MS = 180_000;

/**
 * What the last ask brought back: the run's context, or undefined once the
 * run has gone.
 */
interface Asked {
  readonly context: AttachContext | undefined;
}

/**
 * The next ask's delay, or `false` for none: the wait is over, the run has
 * gone, or its weather is in. Before anything has come back (`asked`
 * undefined) there is still something to wait for.
 */
export function weatherPollMs(
  asked: Asked | undefined,
  waitedMs: number,
): number | false {
  const isWaiting =
    asked === undefined || asked.context?.isWeatherPending === true;
  return isWaiting && waitedMs < WEATHER_WAIT_MS ? WEATHER_POLL_MS : false;
}
