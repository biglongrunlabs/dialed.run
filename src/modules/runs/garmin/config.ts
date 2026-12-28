/**
 * Whether "Import from Garmin" exists on this deployment, and for whom.
 *
 * The Personal API key may be used only by the runner it was issued to, for
 * their own use, so the key and whose it is are both configured, and either
 * one missing hides the feature. `functions.ts` hands in the bindings,
 * because a test inside the isolate cannot change one.
 */
export interface GarminConfig {
  apiKey: string;
  ownerUserId: string;
  /**
  Garmin's own origin unless a test points it at a stub.
  */
  origin: string | undefined;
}

/**
The three settings it reads, by the names the Worker binds them under
(`src/env/env.d.ts`), so a renamed secret fails the build here.
*/
export type GarminVars = Pick<
  Cloudflare.Env,
  "GARMIN_API_KEY" | "GARMIN_OWNER_USER_ID" | "GARMIN_API_ORIGIN"
>;

/**
The configuration, when this runner is the one it is for; undefined for
anyone else, and for everyone until a human sets both secrets (law 5).
*/
export function garminConfigFor(
  vars: GarminVars,
  userId: string,
): GarminConfig | undefined {
  // Blank is unset: `wrangler secret put` takes an empty value, and an
  // empty owner id must never match anyone.
  const apiKey = vars.GARMIN_API_KEY?.trim() ?? "";
  const ownerUserId = vars.GARMIN_OWNER_USER_ID?.trim();
  if (apiKey === "" || !ownerUserId || ownerUserId !== userId) {
    return undefined;
  }
  // `GARMIN_API_ORIGIN`: set only by e2e, which serves a stub.
  const origin = vars.GARMIN_API_ORIGIN?.trim() ?? "";
  return { apiKey, ownerUserId, origin: origin === "" ? undefined : origin };
}

/**
 * What the attribution line says: "Garmin" alone, because the Personal API
 * never names the model.
 */
export const GARMIN_DEVICE_NAME = "Garmin";
