/**
 * What both auth instances are built on: the web's (`./instance`) and the API's
 * (`./api-sessions`), so a rule a runner is held to on the web holds in the app
 * too, and the two cannot drift. Wired to the bindings, so built on call.
 */
import type { BetterAuthPlugin } from "better-auth";

import { env, primaryCoreDb, waitUntil } from "../../env";
import { outboundFetch } from "../../lib/outbound";
import { standInOrigin } from "../../lib/stand-in-origin";
import { accessGate } from "../account/access";
import { authMail } from "../account/verification";
import { emailDepsFromEnv } from "../email";
import { verifyTurnstileToken } from "../ops/edge";
import { captureException } from "../ops/sentry";
import { banGate } from "../safety/runners";
import { stillWorkingTokensOnPrimary } from "./api-tokens";
import { breachVerdict, RANGE_ORIGIN } from "./breached-password";
import type { AuthConfig } from "./create-auth";
import { deletionGate } from "./leaving-gate";

/**
What each instance's config holds alike.
*/
export type SharedParts = Pick<
  AuthConfig,
  "db" | "passwordScreen" | "mail" | "background" | "access"
>;

export function sharedParts(): SharedParts {
  return {
    db: primaryCoreDb(),
    passwordScreen: {
      verdict: (password) =>
        breachVerdict(
          password,
          outboundFetch(env, "breached-password"),
          standInOrigin(
            env.PWNED_PASSWORDS_ORIGIN,
            env.BETTER_AUTH_URL,
            RANGE_ORIGIN,
          ),
        ),
      report: captureException,
    },
    // A reset email lists the read tokens that still work, which the reset does
    // not revoke.
    mail: authMail(
      primaryCoreDb(),
      emailDepsFromEnv,
      captureException,
      stillWorkingTokensOnPrimary,
    ),
    // So no answer is slower for an address that has an account.
    background: waitUntil,
    // Turnstile, the invite code, and the refusal of an address an operator
    // closed.
    access: accessGate(
      primaryCoreDb(),
      verifyTurnstileToken,
      undefined,
      env.CLOSED_ADDRESS_SECRET,
    ),
  };
}

/**
 * Refuse a session wherever one is made, by any provider: to a banned runner,
 * and to an account whose purge has started (ACC-9).
 */
export function sessionGates(): BetterAuthPlugin[] {
  return [banGate(), deletionGate(primaryCoreDb())];
}
