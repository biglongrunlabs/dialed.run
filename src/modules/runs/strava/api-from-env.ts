/**
 * The live Strava adapter from configured secrets, or undefined when Strava
 * is not set up. Behind the module's index, so `modules/dispatch` can hand
 * one to the queue consumer without importing `./api`.
 */
import { env } from "../../../env";
import { outboundFetch } from "../../../lib/outbound";
import { standInOrigin } from "../../../lib/stand-in-origin";
import { STRAVA_ORIGIN } from "./addresses";
import {
  createStravaApi,
  stravaConfigFrom,
  type StravaApi,
  type StravaConfig,
} from "./api";

// Stryker disable next-line BlockStatement
export function stravaConfigFromEnv(): StravaConfig | undefined {
  return stravaConfigFrom(env.STRAVA_CLIENT_ID, env.STRAVA_CLIENT_SECRET);
}

// Equivalent mutant on the body: the only path a test can reach is the
// unconfigured one, because a binding cannot be changed from inside the
// isolate — which is exactly why the decision lives in `stravaConfigFrom`
// and this is the two-line shell that reads the bindings.
// Stryker disable next-line BlockStatement
export function stravaApiFromEnv(): StravaApi | undefined {
  const config = stravaConfigFromEnv();
  // Same reason as the block above: with no configured binding in the
  // isolate, `config` is always undefined here and the other arm cannot be
  // reached. `test/runs/strava-api.test.ts` covers both arms of the
  // decision where it actually lives.
  // Stryker disable next-line ConditionalExpression
  return config === undefined
    ? undefined
    : createStravaApi(
        config,
        outboundFetch(env, "strava"),
        standInOrigin(
          env.STRAVA_API_ORIGIN,
          env.BETTER_AUTH_URL,
          STRAVA_ORIGIN,
        ),
      );
}
