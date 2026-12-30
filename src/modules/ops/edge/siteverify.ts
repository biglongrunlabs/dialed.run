/**
 * Where Turnstile's siteverify is asked (#1501), apart from the check that
 * asks it (`modules/ops/edge/turnstile.ts`), because e2e's stand-in serves
 * the same path from plain Node, which cannot load `env` or Sentry.
 */

import { standInOrigin } from "../../../lib/stand-in-origin";

const CLOUDFLARE_ORIGIN = "https://challenges.cloudflare.com";

/**
Siteverify's path, on Cloudflare's origin or the e2e stand-in's.
*/
export const SITEVERIFY_PATH = "/turnstile/v0/siteverify";

/**
 * Cloudflare's always-pass test secret
 * (https://developers.cloudflare.com/turnstile/troubleshooting/testing/),
 * which local runs and CI verify with. The only secret a stand-in may
 * answer for: Cloudflare accepts every token under it, so a stand-in that
 * says yes says nothing Cloudflare would not, and a real secret is never
 * sent anywhere but Cloudflare.
 */
export const ALWAYS_PASS_SECRET = "1x0000000000000000000000000000000AA";

/**
 * Where siteverify is asked (#1501): Cloudflare's, unless `origin` is a
 * stand-in `standInOrigin` takes and `secret` is the always-pass test
 * secret. e2e sets `TURNSTILE_VERIFY_ORIGIN` to the stub it serves
 * (`e2e/garmin/stub-origin.ts`), so the suite never waits on Cloudflare;
 * no deployment sets it. Anything else is ignored rather than honoured, so
 * the variable cannot point the bot check at a host that always says yes.
 */
export function siteverifyUrl(
  origin: unknown,
  ownAddress: unknown,
  secret: string | undefined,
): string {
  const asked =
    secret === ALWAYS_PASS_SECRET
      ? standInOrigin(origin, ownAddress, CLOUDFLARE_ORIGIN)
      : CLOUDFLARE_ORIGIN;
  return `${asked}${SITEVERIFY_PATH}`;
}
