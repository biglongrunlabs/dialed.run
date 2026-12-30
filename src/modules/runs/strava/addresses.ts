/**
 * Strava's own origin, and the two paths the app calls on it. Apart from
 * the client (`./api`), because e2e's stand-in answers at the same path
 * from plain Node, which cannot load `env`.
 */
export const STRAVA_ORIGIN = "https://www.strava.com";

export const STRAVA_PATHS = {
  token: "/oauth/token",
  /**
   * The successor to `/oauth/deauthorize`, which Strava stops supporting on
   * 1 June 2027. Authenticated with HTTP Basic client credentials.
   */
  revoke: "/oauth/revoke",
} as const;
