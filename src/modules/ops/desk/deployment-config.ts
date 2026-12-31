/**
 * Every var and secret a production deployment sets, by name (#824,
 * design 237): the code's copy of `docs/launch/deployment-plan.md` §2,
 * held against it by `test/ops/deployment-config.node.test.ts` both ways,
 * name, kind and level, so a value added to one cannot be missing from the
 * other.
 *
 * `/api/health` shows an operator each one as set or missing, never its
 * value. The daily digest names each missing one whose level asks for it
 * (`isNamedByDigest`).
 *
 * Pure, importing nothing: the pin test runs in Node, which cannot load
 * `src/env`.
 */

/**
 * The plan's "required" column, word for word.
 *
 * **Set the value in production before the change that lists it here at
 * "yes", "before friends" or "before public" merges.** Production without
 * it fails `/api/health` (`doesFailHealth`), so that merge's own release is
 * refused, and so is every one after it, a security fix included, until
 * the value is set (#2441).
 */
export const configNeeds = [
  "yes",
  "strongly",
  "before friends",
  "before public",
  "for Strava",
  "owner only",
  "optional",
] as const;

export type ConfigNeed = (typeof configNeeds)[number];

const configKinds = ["var", "secret"] as const;

export interface DeploymentValue {
  readonly name: keyof Cloudflare.Env;
  readonly kind: (typeof configKinds)[number];
  readonly need: ConfigNeed;
  /**
   * Missing, `/api/health` answers 503 wherever the Worker runs, not in
   * production alone (`FAILS_HEALTH_EVERYWHERE`).
   */
  readonly failsHealthEverywhere: boolean;
  /**
   * The digest never names it missing (`DIGEST_CANNOT_REPORT`).
   */
  readonly digestCannotReport: boolean;
}

type Name = keyof Cloudflare.Env;

/**
 * §2's names by level, then kind. Grouped rather than one object per
 * row so a level reads as one line of the plan's checklist.
 */
const BY_NEED: Readonly<
  Record<ConfigNeed, Readonly<Partial<Record<DeploymentValue["kind"], Name[]>>>>
> = {
  yes: {
    var: ["BETTER_AUTH_URL", "TURNSTILE_SITE_KEY"],
    secret: [
      "API_SESSION_SECRET",
      "API_TOKEN_SECRET",
      "BETTER_AUTH_SECRET",
      "VISUAL_CROSSING_API_KEY",
      "OPENAI_API_KEY",
      "ADMIN_USER_IDS",
      "TURNSTILE_SECRET_KEY",
    ],
  },
  strongly: {
    var: ["CF_ACCOUNT_ID"],
    secret: ["SENTRY_DSN", "ANALYTICS_SQL_TOKEN"],
  },
  "before friends": {
    secret: [
      "UNSUBSCRIBE_SECRET",
      "CLOSED_ADDRESS_SECRET",
      "MODERATION_THRESHOLDS",
    ],
  },
  "before public": { secret: ["TAKEDOWN_SECRET"] },
  "for Strava": {
    secret: [
      "STRAVA_CLIENT_ID",
      "STRAVA_CLIENT_SECRET",
      "STRAVA_WEBHOOK_VERIFY_TOKEN",
      "STRAVA_WEBHOOK_PATH_SECRET",
      // A secret, not a var (D-208): known only after the deploy.
      "STRAVA_SUBSCRIPTION_ID",
    ],
  },
  "owner only": { secret: ["GARMIN_API_KEY", "GARMIN_OWNER_USER_ID"] },
  optional: {
    secret: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "FIRECRAWL_API_KEY"],
  },
};

/**
 * The values whose absence fails `/api/health` wherever the Worker runs.
 * Others are absent in dev and CI's e2e, which must stay healthy without
 * production's keys.
 */
const FAILS_HEALTH_EVERYWHERE: ReadonlySet<Name> = new Set<Name>([
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "UNSUBSCRIBE_SECRET",
]);

/**
 * The digest's findings travel by Sentry, so without its DSN a line
 * saying so would go nowhere. Health's operator report still shows it.
 */
const DIGEST_CANNOT_REPORT: ReadonlySet<Name> = new Set<Name>(["SENTRY_DSN"]);

export const deploymentConfig: readonly DeploymentValue[] = configNeeds.flatMap(
  (need) =>
    configKinds.flatMap((kind) =>
      (BY_NEED[need][kind] ?? []).map((name) => ({
        name,
        kind,
        need,
        failsHealthEverywhere: FAILS_HEALTH_EVERYWHERE.has(name),
        digestCannotReport: DIGEST_CANNOT_REPORT.has(name),
      })),
    ),
);

/**
 * Whether `/api/health` fails without `value`. In production, every value
 * at a level the site needs now fails it, so the smoke test refuses a
 * release that lacks one (#2441; owner, 2026-12-28). Not "strongly": a
 * missing error reporter must not hold back a fix.
 */
export function doesFailHealth(
  value: DeploymentValue,
  isProduction: boolean,
): boolean {
  const neededInProduction: readonly ConfigNeed[] = [
    "yes",
    "before friends",
    "before public",
  ];
  return (
    value.failsHealthEverywhere ||
    (isProduction && neededInProduction.includes(value.need))
  );
}

/**
 * Whether the digest names `value` when it is missing: only at the levels
 * whose absence it reports every morning. The rest are unset on purpose until
 * their feature is wanted, and a daily alert for them would be noise.
 */
export function isNamedByDigest(value: DeploymentValue): boolean {
  const namedByDigest: readonly ConfigNeed[] = [
    "yes",
    "strongly",
    "before friends",
    "before public",
  ];
  return !value.digestCannotReport && namedByDigest.includes(value.need);
}
