/**
 * dialed-core's app tables, the code form of docs/contracts.md. Changes
 * follow the schema protocol in `.claude/rules/schema.md`. Better Auth's
 * tables are in schema-auth.ts; app tables hold user ids as plain text
 * columns, with no foreign keys.
 */
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import {
  audiences,
  CONDITIONS_SOURCES,
  colorNames,
  strangerAudiences,
  worldAudienceName,
  effortSources,
  garmentFabrics,
  garmentVisibilities,
  HANDLE_SCREEN_STATES,
  garmentLayers,
  runSources,
  THEME_CHOICES,
  garmentWeights,
} from "../lib/contracts";
import { EMAIL_PREFERENCE_KINDS } from "../lib/contracts/email";
import { apiTokenScopes } from "../lib/contracts/api-tokens";
import { GAVE_UP_KINDS } from "../lib/contracts/gave-up";
import { REVIEW_SOURCES } from "../lib/contracts/hold-causes";
import { RATE_LIMIT_KINDS } from "../lib/contracts/rate-limits";
import { PRECIP_LEVELS } from "../lib/contracts/temperature";
import { storedReportReasons } from "../lib/contracts/report-reasons";
import {
  CORRECTION_FIELDS,
  CORRECTION_STATUSES,
} from "../lib/contracts/product-corrections";
import { PRODUCT_GENDERS } from "../lib/contracts/product-genders";
import {
  LINK_AVAILABILITIES,
  MATCH_PATHS,
  MATCH_RULES,
  PRODUCT_CODE_KINDS,
  PRODUCT_CODE_SOURCES,
} from "../lib/contracts/product-links";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * "Shared with signed-in runners" (SHARED or PUBLIC, D-151). The two
 * shared-entry indexes are partial on exactly this expression, and SQLite
 * uses a partial index only for a query that carries the same one, so
 * readers call this rather than writing their own. The values are
 * literals because a bound parameter cannot prove the index's condition.
 */
export function sharedAudience(audience: SQLiteColumn): SQL {
  const values = strangerAudiences()
    .map((value) => `'${value}'`)
    .join(", ");
  return sql`${audience} in (${sql.raw(values)})`;
}

/**
 * "Public on the open web": the entry's audience is `worldAudienceName()`
 * (D-151). `entries_user_world_created` is partial on exactly this, and
 * the open-web rule (`worldVisibleEntry`) calls it, for the same reasons
 * as `sharedAudience` above.
 */
export function worldAudience(audience: SQLiteColumn): SQL {
  const literal = "'" + worldAudienceName() + "'";
  return sql`${audience} = ${sql.raw(literal)}`;
}

export const userProfiles = /*#__PURE__*/ sqliteTable(
  "user_profiles",
  {
    userId: text("user_id").primaryKey(),
    // The runner's handle, stored lowercased; null until O0.
    // `modules/account/handles/username.ts` is the one writer.
    username: text("username"),
    cityLabel: text("city_label"),
    lat: real("lat"),
    lng: real("lng"),
    // The IANA zone of the place above, looked up from Visual Crossing and
    // never typed. The place writer saves NULL and fills it via
    // `waitUntil`; the hourly fill re-drives a NULL beside coordinates.
    // Both write only for the current place, so the zone cannot describe a
    // city the row no longer holds.
    timeZone: text("time_zone"),
    // The newest D1 bookmark this runner's writes reached (D-123): a
    // request opens its read session from it, so no device reads older than
    // the runner's own last write. Stored at `d1_bookmark_at` (seconds) and
    // ignored after a day. `auth/d1-bookmark.ts` alone touches both.
    d1Bookmark: text("d1_bookmark"),
    d1BookmarkAt: integer("d1_bookmark_at"),
    thermalLevel: integer("thermal_level"),
    tempUnit: text("temp_unit", { enum: ["f", "c"] }),
    distanceUnit: text("distance_unit", { enum: ["mi", "km"] }),
    // Who the runner's new entries are for by default (D-109). Several
    // profile inserts rely on the `runners` column default on purpose.
    // Writers only ever store `writableAudienceSchema`.
    defaultAudience: text("default_audience", { enum: audiences })
      .notNull()
      .default("runners"),
    onboardingComplete: integer("onboarding_complete", { mode: "boolean" })
      .notNull()
      .default(false),
    // `bannedAt IS NOT NULL` is the ban: one fact, not a boolean and a
    // date that can disagree.
    bannedAt: integer("banned_at"),
    banReason: text("ban_reason"),
    // Set when a moderator force-renames the runner (task 128, round 27
    // #16): the reason from the fixed list, which O0's "USERNAME CHANGED BY
    // A MODERATOR" field quotes on their next load. Null means no re-pick
    // is owed; 126's screen clears it on Save or Keep.
    usernameResetReason: text("username_reset_reason"),
    // The moderation check's answer about the current handle; `unknown`
    // is what the hourly re-ask retries, as `checking`. Null when none is
    // recorded (a moderator's placeholder). Written in the claim's own
    // UPDATE, so the verdict and its handle cannot disagree.
    usernameScreen: text("username_screen", { enum: HANDLE_SCREEN_STATES }),
    // When `username_screen` was last written: the claim, the verdict, or
    // the re-ask's claim, whose lease it times.
    usernameScreenedAt: integer("username_screened_at"),
    // "Count my runs in anonymous totals" (D-108). Off leaves the runner
    // out of the published totals from the next nightly build, and out of
    // the in-app Same conditions block at once, though they still see it.
    // `onboarding/aggregate-prefs.ts` is the one writer.
    countInTotals: integer("count_in_totals", { mode: "boolean" })
      .notNull()
      .default(true),
    // Settings › Privacy › "Public profile" (D-151, round 41 #86b): off,
    // a signed-out visitor to /@handle sees the not-public page; on, the
    // runner's PUBLIC kits. A PUBLIC default audience needs it on, and
    // turning it off moves that default to SHARED in the same write.
    publicProfile: integer("public_profile", { mode: "boolean" })
      .notNull()
      .default(false),
    // "Show my closet", under it: the rotation on the public profile. Kept
    // while the profile is off, and shown only while it is on.
    publicCloset: integer("public_closet", { mode: "boolean" })
      .notNull()
      .default(false),
    // Settings › Display › Theme (R48·133, design 185): follow the system,
    // or pin light or dark. The device caches it for first paint
    // (`lib/browser/theme.ts`); this is the account's value, which takes
    // over on sign-in. `modules/account/theme.ts` is the one writer.
    theme: text("theme", { enum: THEME_CHOICES }).notNull().default("system"),
    // When the runner last opened Settings › Privacy, in seconds (R55·230):
    // U1's Privacy row carries REVIEW while this is older than the last
    // change to Privacy's settings (`onboarding/privacy-review.ts`, its one
    // reader and writer). NULL until the first visit, which reads as seen
    // when the account was made, so a new account starts with no tag.
    privacySeenAt: integer("privacy_seen_at"),
    // An account the service runs, the production smoke account, hidden
    // from runners by the same floors as a ban and refused shared writes.
    // **No app code writes it**: the owner sets it by hand
    // (docs/deployment.md §9), and `system-account.test.ts` keeps it so.
    systemAccount: integer("system_account", { mode: "boolean" })
      .notNull()
      .default(false),
    // How many times each consent switch has been written. A press lands
    // only on the revision its screen loaded, so a late duplicate writes
    // nothing. A counter, not the value: off, on, off would let the first
    // press's duplicate match again. Every writer bumps its own revision.
    countInTotalsRevision: integer("count_in_totals_revision")
      .notNull()
      .default(0),
    publicProfileRevision: integer("public_profile_revision")
      .notNull()
      .default(0),
    publicClosetRevision: integer("public_closet_revision")
      .notNull()
      .default(0),
    defaultAudienceRevision: integer("default_audience_revision")
      .notNull()
      .default(0),
  },
  (t) => [
    // The re-ask's sweep reads only the rows it might claim. Partial, so
    // the index holds those few and nothing else.
    index("user_profiles_username_screen_pending")
      .on(t.usernameScreen)
      .where(sql`${t.usernameScreen} IN ('unknown', 'checking')`),
    // The zone fill's sweep (design 142): profiles with coordinates and no
    // zone yet. Partial, so it holds only the rows still owed.
    index("user_profiles_zone_owed")
      .on(t.userId)
      .where(
        sql`${t.timeZone} IS NULL AND ${t.lat} IS NOT NULL AND ${t.lng} IS NOT NULL`,
      ),
    // NOCASE does two jobs. It refuses "Maya" beside "maya" even from a
    // writer that forgot to lowercase, and it serves people search: SQLite
    // uses an index for a prefix LIKE only when the collations match, so a
    // BINARY index would scan the table on every keystroke.
    uniqueIndex("user_profiles_username_nocase").on(
      sql`${t.username} COLLATE NOCASE`,
    ),
    // Desk Today's ban counts (`ops/desk/desk.ts`) and D8's Closed filter read
    // the banned accounts only (PR#112-1). Partial, so it holds the few
    // closed accounts rather than every runner.
    index("user_profiles_banned_at")
      .on(t.bannedAt)
      .where(sql`${t.bannedAt} IS NOT NULL`),
  ],
);

/**
 * A closed account's email addresses, kept as a keyed fingerprint after
 * the account purge deletes it (SA-L09; owner, 2026-11-15), so sign-up
 * can refuse the address for 3 years. HMAC-SHA256 under
 * `CLOSED_ADDRESS_SECRET` of the normalised address: the row names no
 * one, and without the secret a guessed address cannot be checked.
 * `closed_at` is when the purge wrote it; the daily sweep deletes a row
 * 3 years on (`closed_addresses_closed`).
 */
export const closedAddresses = /*#__PURE__*/ sqliteTable(
  "closed_addresses",
  {
    hash: text("hash").primaryKey(),
    closedAt: integer("closed_at").notNull(),
  },
  (t) => [index("closed_addresses_closed").on(t.closedAt)],
);

/**
 * Every handle a runner has given up, so `/@old` says the runner changed
 * their name instead of a not-found or someone else's profile.
 *
 * **Never reclaimable by another runner.** Its own runner may take it
 * back, which deletes the row, unless it is locked.
 */
export const usernameHistory = /*#__PURE__*/ sqliteTable(
  "username_history",
  {
    username: text("username").primaryKey(),
    userId: text("user_id").notNull(),
    retiredAt: integer("retired_at").notNull(),
    // Set when a moderator took the handle away (task 128, round 27 #16):
    // a locked handle is refused to **everyone**, its former holder
    // included, so a force-rename cannot be undone from Settings. Null for
    // a handle the runner gave up themselves.
    lockedAt: integer("locked_at"),
  },
  (t) => [
    // Account deletion's read: every handle one runner held.
    index("username_history_user").on(t.userId),
  ],
);

/**
 * A runner's email switches, one row per runner and kind they have
 * touched. **No row means the default**, which is on for the one kind,
 * the Strava run reminder. Transactional emails have no kind here and are
 * always sent.
 */
export const notificationPreferences = /*#__PURE__*/ sqliteTable(
  "notification_preferences",
  {
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: EMAIL_PREFERENCE_KINDS }).notNull(),
    email: integer("email", { mode: "boolean" }).notNull(),
    updatedAt: integer("updated_at").notNull(),
    // The switch's state as a screen saw it (design 321, #1403): every
    // write bumps it, and a press lands only on the revision it loaded.
    // Not `updated_at`, whose seconds let three presses in one second
    // through. A runner with no row is at 0.
    revision: integer("revision").notNull().default(0),
  },
  (t) => [uniqueIndex("notification_preferences_pk").on(t.userId, t.kind)],
);

/**
 * The live emailed link for one runner and purpose: `verify` and `change`
 * confirm an address, `delete` and `token` are described below.
 *
 * **One row, so one live link.** Sending another replaces the hash, which
 * is what stops the old one working; Better Auth's own verification
 * tokens are stateless and cannot be withdrawn. Only the token's SHA-256
 * is kept, so reading this table cannot spend a link. `used_at` tells a
 * used link from an expired or replaced one.
 */
export const emailVerifications = /*#__PURE__*/ sqliteTable(
  "email_verifications",
  {
    userId: text("user_id").notNull(),
    // `delete`: the Desk's link that lets a closed account schedule its
    // own deletion (design 289). `token`: the link that lets an account
    // with no password make one read token (design 346 follow-up). A text
    // enum with no CHECK, so no migration.
    purpose: text("purpose", {
      enum: ["verify", "change", "delete", "token"],
    }).notNull(),
    // The address the link confirms: the account's own for `verify`, the
    // new one for `change`. A `verify` link for an address the account
    // has since left confirms nothing.
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
  },
  (t) => [uniqueIndex("email_verifications_pk").on(t.userId, t.purpose)],
);

/**
 * How many times one subject has been counted for one kind this window.
 * The kinds are `RATE_LIMIT_KINDS`.
 *
 * **A send is keyed by the address, not the account**, and counted
 * whether or not the address has one: a limit only an existing account
 * could hit would reveal that it exists. `subject` is that address
 * (lowercased), a visitor's IP, a runner's id or `GLOBAL_SUBJECT`.
 */
export const rateLimits = /*#__PURE__*/ sqliteTable(
  "rate_limits",
  {
    kind: text("kind", { enum: RATE_LIMIT_KINDS }).notNull(),
    subject: text("subject").notNull(),
    windowStartedAt: integer("window_started_at").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.subject] }),
    // The hourly sweep of counts whose window is long over
    // (`sweepRateLimits`) reads by this; without it the sweep scans.
    index("rate_limits_window").on(t.windowStartedAt),
  ],
);

/**
 * How many times a signed-in runner has tried their current password this
 * window, wherever we ask for it (an email or password change, a new API
 * token, an account deletion). Better Auth's own limiter counts HTTP
 * requests; a server-side `auth.api.verifyPassword` call never passes
 * through it, so without this a session holder could guess the password
 * without limit. One row per runner, cleared by a right answer.
 */
export const passwordAttempts = /*#__PURE__*/ sqliteTable(
  "password_attempts",
  {
    userId: text("user_id").primaryKey(),
    windowStartedAt: integer("window_started_at").notNull(),
    attempts: integer("attempts").notNull(),
  },
  (t) => [
    // The daily sweep of counts whose window is long over
    // (`sweepExpiredAuthRows`) reads by this; without it the sweep scans.
    index("password_attempts_window").on(t.windowStartedAt),
  ],
);

/**
 * An account its runner asked to delete. **While the row exists the
 * runner is leaving**: their entries and profile are hidden by safety's
 * one visibility rule, and Keep undoes it all by deleting the row.
 *
 * **The purge's reconciliation marker** (law 8c). From `purge_after` the
 * daily firing claims the row (`purge_started_at`, law 2), after which
 * Keep no longer can. The row goes last, in the `user` row's batch, so a
 * purge that stops part way is finished by the next firing.
 */
export const accountDeletions = /*#__PURE__*/ sqliteTable(
  "account_deletions",
  {
    userId: text("user_id").primaryKey(),
    requestedAt: integer("requested_at").notNull(),
    purgeAfter: integer("purge_after").notNull(),
    purgeStartedAt: integer("purge_started_at"),
    // Who scheduled it (design 289): `asked`, the runner, from Settings or
    // through the Desk's deletion link; `under_18`, the Desk, closing the
    // account for age. Reopen cancels an `under_18` deletion and never an
    // `asked` one, and the Desk's panel says which it is.
    cause: text("cause", { enum: ["asked", "under_18"] })
      .notNull()
      .default("asked"),
    // When the Desk closed the account for age, whatever the cause: a
    // runner who had asked first keeps `asked` and their own date, and
    // this says the closure was for age all the same. The purge keeps no
    // address fingerprints when it is set, or when the cause is `under_18`.
    closedUnder18At: integer("closed_under_18_at"),
  },
  (t) => [
    // The purge's read: rows past their date, oldest first.
    index("account_deletions_due").on(t.purgeAfter),
  ],
);

/**
 * Which terms each runner accepted, and when. **One row per acceptance**,
 * so a new version keeps the record of the one before. Written as the
 * account is made and by the terms prompt's Accept. `version` is the
 * integer on the terms' own "Version N." line. The unique key makes a
 * repeat keep the first time (law 8b), and serves the gate's
 * latest-version read.
 */
export const termsAcceptances = /*#__PURE__*/ sqliteTable(
  "terms_acceptances",
  {
    userId: text("user_id").notNull(),
    version: integer("version").notNull(),
    acceptedAt: integer("accepted_at").notNull(),
    // How the acceptance happened (round 29 #17): `sign-up` for the one
    // recorded as the account is made, `page` for the terms prompt's
    // Accept. Nullable and additive: rows written before the column
    // existed say nothing, and the export writes them empty.
    how: text("how", { enum: ["page", "sign-up"] }),
  },
  (t) => [uniqueIndex("terms_acceptances_pk").on(t.userId, t.version)],
);

/**
 * A runner's read tokens for the API (design 346 §Tokens). Only a
 * token's SHA-256 is kept, never its value. A revoked row stays, which is
 * what lets the gate answer `TOKEN_REVOKED`; the account purge removes it.
 */
export const apiTokens = /*#__PURE__*/ sqliteTable(
  "api_tokens",
  {
    // A ULID: the rate limiter's key and what a log line names.
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    // SHA-256 of the whole token, lowercase hex.
    tokenHash: text("token_hash").notNull(),
    scope: text("scope", { enum: apiTokenScopes }).notNull(),
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at"),
    // The start of the day after the chosen date, in the runner's zone
    // at mint; null never expires.
    expiresAt: integer("expires_at"),
    revokedAt: integer("revoked_at"),
    // The revoked-token report's own hourly claim (design 346 gate step 6).
    revokedReportedAt: integer("revoked_reported_at"),
  },
  (t) => [
    uniqueIndex("api_tokens_hash").on(t.tokenHash),
    // Settings' list and the cap: one runner's tokens, newest first.
    index("api_tokens_user_created").on(t.userId, t.createdAt),
  ],
);

/**
 * Emailed data exports, one row per "Get a copy".
 *
 * **`status` is the reconciliation marker** (law 8c): `pending` until a
 * consumer claims it (`building`, with a fresh `claim_id`), `ready` once
 * the ZIP is staged and the email owed, `failed` or `too-large` when no
 * ZIP will be made, `expiring` while the hourly sweep deletes an expired
 * one. The ZIP's key is derived from the row and its claim, never stored,
 * so a build whose claim was taken over deletes only what it wrote.
 *
 * `link_token` is the download link's path segment: 128 random bits, not
 * the id, which is partly a timestamp. It opens nothing without the
 * owner's session.
 */
export const dataExports = /*#__PURE__*/ sqliteTable(
  "data_exports",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    linkToken: text("link_token").notNull(),
    status: text("status", {
      enum: ["pending", "building", "ready", "failed", "expiring", "too-large"],
    }).notNull(),
    requestedAt: integer("requested_at").notNull(),
    claimedAt: integer("claimed_at"),
    // Which build holds the claim: a fresh id per claim, so a build whose
    // claim was taken over finishes nothing (its ZIP key carries it too).
    claimId: text("claim_id"),
    readyAt: integer("ready_at"),
    expiresAt: integer("expires_at"),
  },
  (t) => [
    uniqueIndex("data_exports_idempotency").on(t.userId, t.idempotencyKey),
    uniqueIndex("data_exports_link").on(t.linkToken),
    // One export in flight per runner, whatever two racing requests read.
    uniqueIndex("data_exports_in_flight")
      .on(t.userId)
      .where(sql`${t.status} IN ('pending', 'building')`),
    // The row's latest export, for Settings › Account.
    index("data_exports_user").on(t.userId, t.requestedAt),
    // The hourly sweep's reads: by status, oldest first.
    index("data_exports_status").on(t.status, t.requestedAt),
  ],
);

/**
 * Invite codes, stored as `lib/contracts/access.ts` normalizes them. A
 * code works `max_uses` times; revoking stops it at once, and an undo
 * clears `revoked_at`. `idempotency_key` is D7's create form's (law 8b),
 * scoped to the operator; `request_id` is unique, so a second Send invite
 * returns the first one's code.
 */
export const inviteCodes = /*#__PURE__*/ sqliteTable(
  "invite_codes",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    label: text("label"),
    maxUses: integer("max_uses").notNull().default(1),
    createdBy: text("created_by"),
    idempotencyKey: text("idempotency_key"),
    requestId: text("request_id"),
    createdAt: integer("created_at").notNull(),
    revokedAt: integer("revoked_at"),
    // Bumped by every revoke and every restore (design 324, #1418, #1406):
    // what D7's Revoke and Undo hold to. `revoked_at` is whole seconds, so
    // two revokes in one second shared one time.
    revision: integer("revision").notNull().default(0),
  },
  (t) => [
    uniqueIndex("invite_codes_code").on(t.code),
    uniqueIndex("invite_codes_idempotency").on(t.createdBy, t.idempotencyKey),
    uniqueIndex("invite_codes_request").on(t.requestId),
    // D7's Codes list, newest first.
    index("invite_codes_created").on(t.createdAt),
  ],
);

/**
 * A code spent on an account, one row per account.
 *
 * **Written before the account exists, by the id Better Auth's create
 * hook mints**, because no batch of ours can hold its user row. A row
 * counts against the code while an account holds its address *or*
 * `held_until` is ahead, so two sign-ups cannot both take a single-use
 * code and one that died part way frees it.
 *
 * **A use is an address, and permanent.** Uses are counted by distinct
 * `email`, so a retry is the same use, and `confirmed_at` keeps the use
 * spent after the account is deleted.
 */
export const inviteRedemptions = /*#__PURE__*/ sqliteTable(
  "invite_redemptions",
  {
    userId: text("user_id").primaryKey(),
    codeId: text("code_id").notNull(),
    email: text("email").notNull(),
    heldUntil: integer("held_until").notNull(),
    redeemedAt: integer("redeemed_at").notNull(),
    confirmedAt: integer("confirmed_at"),
  },
  (t) => [
    // A code's uses, counted at the claim and listed on D7.
    index("invite_redemptions_code").on(t.codeId),
    // A retried sign-up's live claim, found by address.
    index("invite_redemptions_email").on(t.email),
    // The daily clean-up of claims no account came from (#1338).
    index("invite_redemptions_unconfirmed")
      .on(t.heldUntil)
      .where(sql`${t.confirmedAt} IS NULL`),
  ],
);

/**
 * Au5 · Request access (task 126, ACC-5; round 26 #20): one row per
 * address, lowercased. The first ask's note and place stand while the
 * request is pending or invited; a declined address that asks again is
 * pending again with the new ask's note and place. The receipt is the same
 * whether the row is new, repeated, or the address already has an
 * account. D7 lists the pending ones oldest first.
 */
export const accessRequests = /*#__PURE__*/ sqliteTable(
  "access_requests",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    note: text("note"),
    status: text("status", { enum: ["pending", "invited", "declined"] })
      .notNull()
      .default("pending"),
    // The blocked US state the request came from (`BLOCKED_US_REGIONS`:
    // "MS", "TN"), as the ask that made or re-opened it was placed; null
    // anywhere else. D7 shows it and will not invite while the state is
    // still listed.
    blockedRegion: text("blocked_region"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("access_requests_email").on(t.email),
    index("access_requests_status_created").on(t.status, t.createdAt),
    // The daily sweep of requests answered 90 days ago
    // (`forgetAnsweredRequests`) reads by status and answer time.
    index("access_requests_status_updated").on(t.status, t.updatedAt),
  ],
);

/**
 * One ask on Au5 or the marketing site's form, before its address is
 * confirmed: what was asked, and the hash of the token its confirm link
 * carries (never the token). Confirming it writes the access request
 * (`access_requests`) with this ask's note and place; until then the
 * ask is nowhere on D7. The daily sweep deletes an ask once its link has
 * run out, confirmed or not.
 */
export const accessAsks = /*#__PURE__*/ sqliteTable(
  "access_asks",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    note: text("note"),
    blockedRegion: text("blocked_region"),
    tokenHash: text("token_hash").notNull(),
    createdAt: integer("created_at").notNull(),
    confirmedAt: integer("confirmed_at"),
    // Law 8b's key, minted when Au5's form mounts, so a retried request
    // keeps one ask and sends one link (#1280). Scoped to the address the
    // ask names, the nearest thing a signed-out form has to its user.
    // `NULL` for an ask the marketing site's form posted, which sends none.
    idempotencyKey: text("idempotency_key"),
  },
  (t) => [
    uniqueIndex("access_asks_token").on(t.tokenHash),
    uniqueIndex("access_asks_idempotency").on(t.email, t.idempotencyKey),
    // The account purge forgets a proved address's asks.
    index("access_asks_email").on(t.email),
    // The daily sweep of asks whose link has run out.
    index("access_asks_created").on(t.createdAt),
  ],
);

export const brands = /*#__PURE__*/ sqliteTable(
  "brands",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    normalized: text("normalized").notNull(),
    seeded: integer("seeded", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("brands_normalized").on(t.normalized)],
);

export const products = /*#__PURE__*/ sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    brandId: text("brand_id").notNull(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    sourceUrl: text("source_url"),
    categoryHint: text("category_hint"),
    // The specific thing this product is: singlet, tee, half-zip. Read off
    // the product's page by enrichment, never parsed from a runner's text.
    // Distinct from `category_hint`, which holds a category.
    type: text("type"),
    // The layer the product's page reads as (design 318), applied by
    // enrichment like weight and fabric and lent to a garment's blank.
    layer: text("layer", { enum: garmentLayers }),
    fabricComposition: text("fabric_composition"),
    fabricParts: text("fabric_parts"),
    weight: text("weight", { enum: garmentWeights }),
    fabric: text("fabric", { enum: garmentFabrics }),
    // Null means "not stated", which is distinct from false.
    windResistant: integer("wind_resistant", { mode: "boolean" }),
    waterResistant: integer("water_resistant", { mode: "boolean" }),
    extracted: text("extracted"),
    extractionStatus: text("extraction_status", {
      enum: ["none", "pending", "done", "failed"],
    })
      .notNull()
      .default("none"),
    // A failure inside the hourly sweep's day of retries, held here until
    // the product is abandoned, because the Desk's Gave up lists only jobs
    // the system stopped retrying. `extraction_error` is null for a dead
    // letter; null `extraction_tries` means nothing is waiting. Both are
    // cleared on success and on listing.
    extractionError: text("extraction_error"),
    extractionTries: integer("extraction_tries"),
    // When the Desk applied a name correction (R48·130): a brand's page
    // does not rename the product after it (design 364 §3). On the row, not
    // read from the correction, which the filer's account deletion purges.
    // Additive.
    nameCorrectedAt: integer("name_corrected_at"),
    // The cut its brand names (design 369): part of the identity with
    // brand and name, null when none is known, which is its own identity.
    // Set when the product is made, or by the once-only backfill from its
    // name's words; a read never changes it. Additive.
    gender: text("gender", { enum: PRODUCT_GENDERS }),
    status: text("status", { enum: ["active", "hidden"] })
      .notNull()
      .default("active"),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    // The identity before gender joined it (D-30). Dropped by the
    // contract step of design 369 §6, the deploy after the expand: while
    // it stands, a second cut of a name is refused by it, and a save falls
    // back to the product it refuses for (`gender_held`).
    uniqueIndex("products_brand_name").on(t.brandId, t.normalizedName),
    // The identity (design 369): brand, name and gender, with null as its
    // own value, so a product with no gender and a women's of one name
    // are two rows. A product is made with this as its conflict target.
    uniqueIndex("products_brand_name_gender").on(
      t.brandId,
      t.normalizedName,
      sql`coalesce(${t.gender}, '')`,
    ),
    // The hourly sweep's re-drive and Gave up listing, and the digest's
    // count, read `failed` by `created_at`. Partial, so it holds only the
    // few failed rows, and no insert writes to it. Its callers state this
    // predicate as a literal (`extractionFailed`), so the planner can
    // match it.
    index("products_extraction_failed")
      .on(t.createdAt)
      .where(sql`${t.extractionStatus} = 'failed'`),
    // The hourly re-drive's other half: `pending` older than a grace
    // window, read by `created_at`. Partial, so it holds only rows with a
    // read in flight, and no insert writes to it.
    index("products_extraction_pending")
      .on(t.createdAt)
      .where(sql`${t.extractionStatus} = 'pending'`),
    // The digest's extraction yield reads the most recent 1000 `done`
    // products, newest first, so it walks the tail of this index and stops
    // instead of scanning and sorting the table.
    index("products_extraction_done")
      .on(t.createdAt)
      .where(sql`${t.extractionStatus} = 'done'`),
    // The rows a runner made, unnamed when their account is purged (#1338).
    index("products_created_by").on(t.createdBy),
  ],
);

export const productSnapshots = /*#__PURE__*/ sqliteTable(
  "product_snapshots",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    url: text("url").notNull(),
    r2Key: text("r2_key").notNull(),
    // "text" is the page's rendered text, searched for a fibre percentage.
    // The column has no CHECK, so widening the set needs no migration.
    rung: text("rung", {
      enum: ["jsonld", "shopify", "og", "text", "llm", "none"],
    }).notNull(),
    fetchedAt: integer("fetched_at").notNull(),
  },
  (t) => [
    // A product's pages, newest first: enrichment's reuse and re-extract
    // reads, and the Desk's "is there a stored page to re-run" (D6), which
    // had no index and scanned every snapshot.
    index("product_snapshots_product_fetched").on(t.productId, t.fetchedAt),
  ],
);

/**
 * A product link's read, before anyone has named the product: one row per
 * link, as `productLinkSchema` stores it. A link whose row has a product
 * is a catalogue hit.
 *
 * - **No user id.** The row is the shop's page and what was read off it,
 *   so the account purge has nothing here.
 * - `extracted` is what the ladder found (`extractedProductSchema`, JSON),
 *   and `snapshot_r2_key` the page it read, which a save hands to the
 *   product it names so the page is not fetched twice.
 * - `product_id` is set when a save names the product or the page matches
 *   one, or by the seed.
 * - `claimed_at` starts the read's two-minute deadline.
 */
export const linkReads = /*#__PURE__*/ sqliteTable(
  "link_reads",
  {
    id: text("id").primaryKey(),
    url: text("url").notNull(),
    status: text("status", { enum: ["pending", "done", "failed"] }).notNull(),
    extracted: text("extracted"),
    rung: text("rung", {
      enum: ["jsonld", "shopify", "og", "text", "llm", "none"],
    }),
    snapshotR2Key: text("snapshot_r2_key"),
    // Where the fetch landed (design 364 §4): whether the page was the
    // brand's own decides which codes are trusted and whether it names the
    // product, on a save or a resumed read as on a fresh one. Additive.
    landedUrl: text("landed_url"),
    productId: text("product_id"),
    claimedAt: integer("claimed_at"),
    tries: integer("tries"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    // The paste's lookup, and what makes a link's read one row.
    uniqueIndex("link_reads_url").on(t.url),
    // Which products' links are still being read: the closet tile's
    // [READING].
    index("link_reads_product").on(t.productId),
    // The hourly sweep's re-drive: `pending` past its grace, by claim.
    index("link_reads_pending")
      .on(t.claimedAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * A brand's own web domains, in `domainOf`'s form: a link on one is the
 * brand's, and outranks a retailer's in `linkRoles`. A regional store is
 * a row like the home site.
 *
 * **Seeded by migration only.** Nothing adds a row at run time, so a
 * look-alike shop cannot make itself a brand's link.
 */
export const brandDomains = /*#__PURE__*/ sqliteTable(
  "brand_domains",
  {
    domain: text("domain").primaryKey(),
    brandId: text("brand_id").notNull(),
    addedBy: text("added_by").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  // A brand's own domains, for its match decisions.
  (t) => [index("brand_domains_brand").on(t.brandId)],
);

/**
 * The links a product is known by, at most `MAX_LINKS_PER_PRODUCT` and
 * any the Desk pins past it. `linkRoles` derives which one a product reads
 * and which it shows; `products.source_url` follows the one it reads.
 *
 * - **No user id**: a link is the shop's page.
 * - `url_key` is the link with its query, fragment, `www.` and trailing
 *   slash taken off, so one page is one row however it was pasted.
 * - `read_ok`, `last_read_at` and `availability` are what the last read of
 *   this link found; null until one has.
 * - `pinned_at` is when the Desk applied a link correction, and outranks
 *   every other pick.
 */
export const productLinks = /*#__PURE__*/ sqliteTable(
  "product_links",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    url: text("url").notNull(),
    urlKey: text("url_key").notNull(),
    domain: text("domain").notNull(),
    firstSeenAt: integer("first_seen_at").notNull(),
    lastReadAt: integer("last_read_at"),
    readOk: integer("read_ok", { mode: "boolean" }),
    availability: text("availability", { enum: LINK_AVAILABILITIES }),
    pinnedAt: integer("pinned_at"),
  },
  (t) => [uniqueIndex("product_links_product_url").on(t.productId, t.urlKey)],
);

/**
 * A product's codes, a GTIN for one size and colour or a style number, so
 * a page carrying any of them finds it. Only a trusted code is kept: a
 * GTIN from any page, a style number only from the brand's own. The first
 * product mapped keeps the code, except that the brand's own page
 * (`source` `brand`) replaces another's (`other`), never the reverse.
 */
export const productCodes = /*#__PURE__*/ sqliteTable(
  "product_codes",
  {
    brandId: text("brand_id").notNull(),
    kind: text("kind", { enum: PRODUCT_CODE_KINDS }).notNull(),
    code: text("code").notNull(),
    productId: text("product_id").notNull(),
    source: text("source", { enum: PRODUCT_CODE_SOURCES }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.brandId, t.kind, t.code] })],
);

/**
 * Every match decision: what came in, the products weighed, the rule that
 * answered and what the model said if asked. A later merge or split works
 * from it. `product_id` is null when nothing matched, since a save logs
 * before it creates; for `name_taken` it is the product a brand's page
 * would have renamed. `facts` and `candidates` are JSON.
 */
export const productMatchDecisions = /*#__PURE__*/ sqliteTable(
  "product_match_decisions",
  {
    id: text("id").primaryKey(),
    createdAt: integer("created_at").notNull(),
    brandId: text("brand_id").notNull(),
    path: text("path", { enum: MATCH_PATHS }).notNull(),
    facts: text("facts").notNull(),
    candidates: text("candidates").notNull(),
    rule: text("rule", { enum: MATCH_RULES }).notNull(),
    model: text("model"),
    probability: real("probability"),
    threshold: real("threshold"),
    productId: text("product_id"),
    tokens: integer("tokens"),
    error: text("error"),
  },
);

/**
 * How often a garment's product link is opened (design 364, #1680): one
 * row per runner whose garment it is, product and UTC day, rolled up
 * daily from the opens `/out` records in Analytics Engine
 * (`products/links/opens-rollup.ts`). Nothing about who opened it: no
 * viewer, address or browser (privacy policy, "Your closet"). The runner
 * leads the key, so the account purge deletes their rows with one seek;
 * `product_link_clicks_day` lets the rollup replace one day. Additive.
 */
export const productLinkClicks = /*#__PURE__*/ sqliteTable(
  "product_link_clicks",
  {
    ownerId: text("owner_id").notNull(),
    productId: text("product_id").notNull(),
    day: text("day").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.productId, t.day] }),
    index("product_link_clicks_day").on(t.day),
  ],
);

/**
 * A runner's correction to a shared product's fact (D-163), applied or
 * declined on the Desk.
 *
 * - **One waiting row per runner, product and field**
 *   (`product_corrections_waiting`, partial): a second one replaces the
 *   first. A decided row leaves the index, so the runner can file again.
 * - `value` is the text, the enum word, or `yes`/`no`.
 * - `garment_id` is the piece the outcome's bell row opens.
 */
export const productCorrections = /*#__PURE__*/ sqliteTable(
  "product_corrections",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    userId: text("user_id").notNull(),
    garmentId: text("garment_id").notNull(),
    field: text("field", { enum: CORRECTION_FIELDS }).notNull(),
    value: text("value").notNull(),
    // "How do you know?": optional, the runner's own words.
    note: text("note"),
    status: text("status", { enum: CORRECTION_STATUSES })
      .notNull()
      .default("waiting"),
    // Decline's optional reason, word for word: the filer reads it.
    reason: text("reason"),
    decidedBy: text("decided_by"),
    decidedAt: integer("decided_at"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("product_corrections_waiting")
      .on(t.userId, t.productId, t.field)
      .where(sql`${t.status} = 'waiting'`),
    uniqueIndex("product_corrections_idempotency").on(
      t.userId,
      t.idempotencyKey,
    ),
    // The Desk's queue and its rail count: waiting rows, grouped by
    // product, field and value. Partial, so it holds only the waiting.
    index("product_corrections_queue")
      .on(t.productId, t.field, t.value)
      .where(sql`${t.status} = 'waiting'`),
    // The queue header's "decided today". Partial: a waiting row has none.
    index("product_corrections_decided")
      .on(t.decidedAt)
      .where(sql`${t.decidedAt} is not null`),
  ],
);

export const wardrobeItems = /*#__PURE__*/ sqliteTable(
  "wardrobe_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    category: text("category", {
      enum: [
        "top",
        "bottom",
        "headwear",
        "neckwear",
        "gloves",
        "socks",
        "shoes",
        "accessory",
      ],
    }).notNull(),
    // The runner's own type, or the product's where they gave none. Null
    // means not known. Not enum-constrained, unlike `category`: the legal
    // values depend on the category, which a column check cannot express,
    // so `garmentSchema` is the gate.
    type: text("type"),
    layer: text("layer", { enum: garmentLayers }),
    weight: text("weight", { enum: garmentWeights }),
    fabric: text("fabric", { enum: garmentFabrics }),
    // Null means "not stated", which is distinct from false and lets the
    // product's value fill the gap.
    windResistant: integer("wind_resistant", { mode: "boolean" }),
    waterResistant: integer("water_resistant", { mode: "boolean" }),
    estTempLowC: real("est_temp_low_c"),
    estTempHighC: real("est_temp_high_c"),
    brand: text("brand"),
    name: text("name").notNull(),
    size: text("size"),
    // The colourway the runner typed, "Obsidian": a caption, never parsed
    // into the structured name below.
    color: text("color"),
    // §AH's thirteen locked names, two classes (lib/contracts.ts derives
    // the enum from the classes). Nullable and never backfilled — mapping
    // "Obsidian" to black is the parser round 5 refused.
    colorName: text("color_name", { enum: colorNames }),
    // Six-digit lowercase hex with the '#', optional beside an optional
    // name. Only the runner gives it.
    colorHex: text("color_hex"),
    // How much a piece is built to be seen. **Not `visibility`**, the
    // column below, which is the moderation state. `hi_viz` exempts a
    // garment from the colour tiebreak; `reflective` does not, because the
    // base colour is still what shows.
    visibilityLevel: text("visibility_level", { enum: garmentVisibilities }),
    photoKey: text("photo_key"),
    // The photo's perceptual hash (D-142): 16 hex chars of dHash, taken
    // from the upload before it is re-encoded. Written and cleared in the
    // same statement as `photo_key`, so it never outlives the photo it
    // describes. Read only in `safety/review`. NULL matches nothing.
    photoFingerprint: text("photo_fingerprint"),
    productUrl: text("product_url"),
    productId: text("product_id"),
    // The cut the runner chose on F (design 369 §4), and the gender of the
    // product a save makes or finds: the runner's, so an edit shows it and
    // no product link read overwrites it. Null is none. Additive; filled
    // from the product's by the once-only backfill.
    gender: text("gender", { enum: PRODUCT_GENDERS }),
    origin: text("origin", { enum: ["manual", "taplist"] })
      .notNull()
      .default("manual"),
    // Law 8b's key: minted when the form mounts and resent on every retry.
    // Null for a row no form made.
    idempotencyKey: text("idempotency_key"),
    retired: integer("retired", { mode: "boolean" }).notNull().default(false),
    // When the piece was retired, in epoch seconds, written and cleared in
    // the same statement as `retired`. A retired piece with a null here
    // shows `[RETIRED]` undated.
    retiredAt: integer("retired_at"),
    // The photo's moderation state, in entry_photos.screen_status's
    // vocabulary on purpose, since one path screens both. 'ok' is the
    // default and means "never screened", which is distinct from 'pass'.
    visibility: text("visibility", {
      enum: ["ok", "pending", "pass", "flagged", "hidden_pending_review"],
    })
      .notNull()
      .default("ok"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("wardrobe_user_category").on(t.userId, t.category),
    index("wardrobe_product").on(t.productId),
    // Scoped to the user, like runs': keys come from the client, so one
    // account's key must never return another's row.
    uniqueIndex("wardrobe_idempotency").on(t.userId, t.idempotencyKey),
    // The hourly retry of garment photos still to be screened (#1338).
    // Partial, so it holds those few and not every garment.
    index("wardrobe_screening_pending")
      .on(t.visibility)
      .where(sql`${t.visibility} = 'pending'`),
  ],
);

/**
 * A draft piece: one link from a bulk paste, waiting for its runner to add
 * it to the closet or discard it.
 *
 * **It stores only what nothing else knows.** What the draft is filled
 * with and its state are read from the `link_reads` row through the
 * mapping that fills F, so a draft and the form cannot disagree. `read_id`
 * is null for a link no read was asked for.
 *
 * The unique pair is the paste's idempotency (law 8b). `OPEN_DRAFTS_CAP`
 * per runner bounds the table without an expiry job.
 */
export const closetDrafts = /*#__PURE__*/ sqliteTable(
  "closet_drafts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    url: text("url").notNull(),
    readId: text("read_id"),
    // When the runner's reads come back (epoch seconds), for a draft
    // pasted past them: it holds no read until the runner asks for one
    // (owner, 2026-12-02, Round 67's 395.7).
    readsBackAt: integer("reads_back_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("closet_drafts_user_url").on(t.userId, t.url),
    // The list, oldest first, and the open count.
    index("closet_drafts_user_created").on(t.userId, t.createdAt),
  ],
);

export const runs = /*#__PURE__*/ sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    source: text("source", { enum: runSources }).notNull(),
    startedAt: integer("started_at").notNull(),
    durationS: integer("duration_s").notNull(),
    distanceM: real("distance_m").notNull(),
    lat: real("lat"),
    lng: real("lng"),
    indoor: integer("indoor", { mode: "boolean" }).notNull().default(false),
    effort: text("effort", { enum: ["easy", "steady", "workout", "race"] }),
    title: text("title").notNull(),
    // Law 8b's key, one per composed submission: the UNIQUE index below
    // makes a resend a no-op, not a second run. Null for an imported run.
    idempotencyKey: text("idempotency_key"),
    weatherStatus: text("weather_status", {
      enum: ["none", "pending", "attached", "manual", "failed"],
    })
      .notNull()
      .default("none"),
    // When the Strava reminder this imported run (a file or a Garmin
    // activity) answers was paired with it. One import clears one
    // reminder: a run with it set can neither clear nor suppress another.
    // NULL for a manual run and for an import with no reminder yet.
    reminderMatchedAt: integer("reminder_matched_at"),
    // Read from the uploaded file (D-111, design 132). `duration_s` is
    // elapsed time and keeps running through a pause; this is the time the
    // runner was moving, which is what pace is computed from when present.
    // NULL for a manual run, an indoor run, and a file that cannot say.
    movingS: integer("moving_s"),
    // Metres climbed: the watch's own total (FIT), or a hysteresis sum of
    // the file's altitudes (TCX, GPX). NULL on the same terms as moving_s,
    // and for a file with no altitude in it.
    elevationGainM: real("elevation_gain_m"),
    // The runner's own perceived effort, 1–10, as the watch asked it after
    // the run (FIT `session.workout_rpe`, stored there ×10; plan 160).
    // NULL for a manual run and for a file whose watch did not ask.
    rpe: integer("rpe"),
    // Who chose `effort` (G5): `watch` while it is the prefill from `rpe`,
    // `runner` once they tap. NULL when nothing has chosen it.
    effortSource: text("effort_source", { enum: effortSources }),
    // The device Garmin's API names for the run, for the attribution line
    // (G1): "Garmin" alone until the API gives a model (plan 160). NULL for
    // any run that did not come through that API.
    deviceName: text("device_name"),
    // The run's identifier where it came from: a Health workout's (design
    // 379). NULL for every other source; a Garmin run's is on its import.
    externalId: text("external_id"),
  },
  (t) => [
    index("runs_user_started").on(t.userId, t.startedAt),
    // Scoped to the user: keys are client-generated, so one user's key must
    // never collide with another's.
    uniqueIndex("runs_idempotency").on(t.userId, t.idempotencyKey),
    // One run a workout. SQLite holds NULLs distinct, so a run with no
    // identifier is never refused by it.
    uniqueIndex("runs_external").on(t.userId, t.source, t.externalId),
    // The hourly weather retry (`retryPendingWeather`) reads only the runs
    // still waiting for weather, per runner, oldest first (#1566). Partial,
    // so it holds those few and the read never walks the whole history.
    index("runs_weather_pending")
      .on(t.userId, t.startedAt)
      .where(sql`${t.weatherStatus} = 'pending'`),
    // The runs whose weather was given up on, for the daily backlog check
    // (#1338). Partial, as the one above.
    index("runs_weather_failed")
      .on(t.weatherStatus)
      .where(sql`${t.weatherStatus} = 'failed'`),
  ],
);

/**
 * A copy of each run's judged conditions, in core (D-175), so the
 * conditions consensus reads only the runs in the viewer's band instead
 * of every shared run and then its weather in the other database.
 *
 * One row per run, written in two halves, each in the batch that changes
 * the fact it copies:
 *
 * - **Weather's half** (`feels_like_c` through `source`): `setStatus` in
 *   `weather/attach.ts`. The hourly retry clears it on a run that is
 *   `pending` again.
 * - **Feed's half** (`verdict`, `entry_created_at`, `entry_shared`):
 *   `feed/entries/entries.ts`, cleared when the entry is retracted.
 *
 * `judged_feels_like_c` is `judgedFeelsLikeC` in SQL, and a test pins the
 * two; `judged_bucket` floors it for the band index.
 *
 * This is not authority: audience, moderation and the totals opt-out are
 * read live in the consensus's join. `entry_shared` only keeps private
 * entries out of the index. It holds no note, photo, place or start time.
 */
export const runConditions = /*#__PURE__*/ sqliteTable(
  "run_conditions",
  {
    runId: text("run_id").primaryKey(),
    userId: text("user_id").notNull(),
    feelsLikeC: real("feels_like_c"),
    minFeelsLikeC: real("min_feels_like_c"),
    maxFeelsLikeC: real("max_feels_like_c"),
    precipClass: text("precip_class", { enum: PRECIP_LEVELS }),
    source: text("source", { enum: CONDITIONS_SOURCES }),
    verdict: integer("verdict"),
    entryCreatedAt: integer("entry_created_at"),
    entryShared: integer("entry_shared", { mode: "boolean" })
      .notNull()
      .default(false),
    judgedFeelsLikeC: real("judged_feels_like_c").generatedAlwaysAs(
      sql`CASE WHEN "verdict" < 0 THEN "min_feels_like_c" WHEN "verdict" > 0 THEN "max_feels_like_c" ELSE "feels_like_c" END`,
      { mode: "virtual" },
    ),
    // Floor, for negatives too: CAST truncates toward zero, so the offset
    // lifts every feels-like a runner could meet above zero first.
    judgedBucket: integer("judged_bucket").generatedAlwaysAs(
      sql`CAST("judged_feels_like_c" + 1000 AS INTEGER) - 1000`,
      { mode: "virtual" },
    ),
  },
  (t) => [
    index("run_conditions_band")
      .on(t.precipClass, t.judgedBucket, t.entryCreatedAt)
      .where(sql`${t.entryShared} = 1 AND ${t.source} != 'manual'`),
    // The account purge's delete, by runner.
    index("run_conditions_user").on(t.userId),
  ],
);

export const outfitEntries = /*#__PURE__*/ sqliteTable(
  "outfit_entries",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    userId: text("user_id").notNull(),
    verdict: integer("verdict"),
    // Who may see the entry (D-109). **Fails closed**: the default is
    // `private`, so a writer that forgot the column hides the entry rather
    // than publishing it.
    audience: text("audience", { enum: audiences })
      .notNull()
      .default("private"),
    // Deliberately NOT the audience, which is the runner's own choice: an
    // entry hidden for review must go back to the audience it had when it
    // is approved. Public reads require 'ok'; the owner's reads ignore it,
    // so a reported entry stays visible to its author.
    moderationStatus: text("moderation_status", {
      enum: ["ok", "hidden_pending_review", "removed"],
    })
      .notNull()
      .default("ok"),
    caption: text("caption"),
    createdAt: integer("created_at").notNull(),
    // The runner's own state of the kit as a screen saw it: a save lands
    // only on the revision it loaded, and bumps it. Without it a late
    // duplicate of an older save could re-share a kit made PRIVATE since.
    // Moderation never touches it.
    revision: integer("revision").notNull().default(0),
  },
  (t) => [
    uniqueIndex("entries_run").on(t.runId),
    index("entries_user_created").on(t.userId, t.createdAt),
    // Shared entries, newest first. Partial on `sharedAudience`, because
    // two audience values in an indexed column cannot seek and come back
    // in `created_at` order. `moderationStatus` leads because every public
    // read filters on it; left out, the filter would run after LIMIT.
    index("entries_shared_created")
      .on(t.moderationStatus, t.createdAt)
      .where(sharedAudience(t.audience)),
    // One runner's shared entries, newest first: the Following feed's
    // per-author seek and H's entries. Seeking per followee makes the rows
    // read scale with who the viewer follows, not with every runner.
    index("entries_user_shared_created")
      .on(t.userId, t.moderationStatus, t.createdAt)
      .where(sharedAudience(t.audience)),
    // One runner's PUBLIC kits, newest first: the public profile's list
    // (/@handle, round 41 #86d), read with no viewer at all.
    index("entries_user_world_created")
      .on(t.userId, t.moderationStatus, t.createdAt)
      .where(worldAudience(t.audience)),
  ],
);

export const outfitEntryItems = /*#__PURE__*/ sqliteTable(
  "outfit_entry_items",
  {
    entryId: text("entry_id").notNull(),
    itemId: text("item_id").notNull(),
    flag: text("flag", { enum: ["too_much", "not_enough"] }),
  },
  (t) => [
    uniqueIndex("entry_items_pk").on(t.entryId, t.itemId),
    // The read API's piece reads (design 346): the kits one piece is in,
    // which `entry_items_pk` cannot seek because it leads with the entry.
    // `/out` (design 364, #1680) reads it too, for the kits a garment is on.
    index("entry_items_item").on(t.itemId, t.entryId),
  ],
);

export const entryTags = /*#__PURE__*/ sqliteTable(
  "entry_tags",
  {
    entryId: text("entry_id").notNull(),
    tag: text("tag").notNull(),
  },
  (t) => [uniqueIndex("entry_tags_pk").on(t.entryId, t.tag)],
);

/**
 * Law 8b's key for what a runner's form created, kept apart from what it
 * made so it **outlives it**: a key on the target's own row would go with
 * a Retract or Delete, and a late duplicate of the create would make it
 * again. A repeat answers the first call's `target_id` and writes nothing.
 * Only the account's purge removes a row. `kind` keeps a key minted for
 * one form from answering another's.
 */
export const idempotencyKeys = /*#__PURE__*/ sqliteTable(
  "idempotency_keys",
  {
    userId: text("user_id").notNull(),
    // What the key made (designs 321, 324). A TS enum only: SQLite holds
    // no CHECK on it, so a new kind needs no migration.
    kind: text("kind", {
      enum: [
        "entry",
        "entry_photo",
        "block",
        "domain_deny",
        // A closet piece, by F's add, a draft's add or a tap (design 325).
        "garment",
        // A bulk paste's press; its target is how many it drafted.
        "paste",
        // A closet piece's photo; its target is the version stored.
        "garment_photo",
        // A product correction's filing; its target is the product.
        "correction",
        // An email change's press; it names nobody, since the address
        // may be another runner's (design 324).
        "email_change",
        // A handle claim's press, kept only with a claim that landed.
        "handle_claim",
        // A run logged by hand; its target is the run (design 325).
        "run",
        // A run file's upload or a Garmin import; its target is the
        // import, whose own key column is one space for both.
        "run_import",
        // An account deletion's press; its target is the day it ends.
        "deletion",
        // A data export's press; its target is the export, which the hourly
        // sweep deletes (design 380).
        "export",
        // A read token's Create; its target is the token (design 346).
        "api_token",
        // A takedown press; its target is the subject. Kept only for a
        // press answered without a record of its own, which a copy of it
        // then answers the same way.
        "takedown",
        // A workout from Apple Health, by its Health identifier; its
        // target is the run it made. Kept when that run is deleted, so the
        // workout sent again does not bring it back (design 379).
        "health_workout",
      ],
    }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    targetId: text("target_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("idempotency_keys_pk").on(t.userId, t.kind, t.idempotencyKey),
  ],
);

export const entryPhotos = /*#__PURE__*/ sqliteTable(
  "entry_photos",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id").notNull(),
    photoKey: text("photo_key").notNull(),
    position: integer("position").notNull(),
    // Law 8b's key: minted when the form mounts and resent on every retry.
    // Null for a row no form made.
    idempotencyKey: text("idempotency_key"),
    // The photo's perceptual hash (D-142): 16 hex chars of dHash, taken
    // from the upload before it is re-encoded. On the photo's own row, so
    // every path that deletes the photo deletes it. Read only in
    // `safety/review`. NULL matches nothing.
    fingerprint: text("fingerprint"),
    // 'pending' is the marker the screening-retry cron reconciles against
    // (law 8c). Public reads require 'pass', so a classifier outage only
    // means "nobody else sees it yet" (law 5); the owner's reads skip only
    // 'removed', a copyright takedown's hide (D-130).
    screenStatus: text("screen_status", {
      enum: ["pending", "pass", "flagged", "hidden_pending_review", "removed"],
    })
      .notNull()
      .default("pending"),
  },
  (t) => [
    // The retry sweep reads "still pending, oldest first".
    index("entry_photos_screen_status").on(t.screenStatus, t.id),
    // Scoped to the *entry*, not the user like every other key: an entry
    // has one owner and the upload path refuses anyone else, so two users
    // cannot reach the same key.
    uniqueIndex("entry_photos_idempotency").on(t.entryId, t.idempotencyKey),
    // An entry's photos in one screen state: the open web's photo read
    // (`served`) asks for several entries' passed photos at once, and with
    // only the two above the planner seeks by status and reads every
    // passed photo on the site (#565).
    index("entry_photos_entry_status").on(t.entryId, t.screenStatus),
  ],
);

/**
 * The copies of photos on PUBLIC kits in the public bucket (D-153), one
 * row per object there.
 *
 * **Its own table, with no foreign keys**, because the copy must outlive
 * the photo's row: a delete takes the photo rows in its own batch, and a
 * key held only there would leave a public object nothing names. The
 * reconcile (`ops/public-web/public-photos.ts`) deletes every copy whose
 * photo is no longer a screened photo on a world-visible kit, the row last.
 *
 * Written before the object (law 2): a NULL `published_at` is a copy owed,
 * and no object is ever put under a key this table does not hold.
 */
export const publicPhotos = /*#__PURE__*/ sqliteTable(
  "public_photos",
  {
    // The object's key in the public bucket and its URL's path: 128
    // random bits, derived from nothing (`lib/public-photos.ts`).
    key: text("key").primaryKey(),
    photoId: text("photo_id").notNull(),
    entryId: text("entry_id").notNull(),
    userId: text("user_id").notNull(),
    createdAt: integer("created_at").notNull(),
    // When the object landed; NULL while it is owed. The page shows only
    // a published copy.
    publishedAt: integer("published_at"),
  },
  (t) => [
    // One copy per photo: the claim's conflict target.
    uniqueIndex("public_photos_photo").on(t.photoId),
    // The reconcile's scopes: a kit's copies, and a runner's.
    index("public_photos_entry").on(t.entryId),
    index("public_photos_user").on(t.userId),
  ],
);

export const follows = /*#__PURE__*/ sqliteTable(
  "follows",
  {
    followerId: text("follower_id").notNull(),
    followeeId: text("followee_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("follows_pk").on(t.followerId, t.followeeId),
    // A runner's followers: the own profile's count
    // (`feed/following/follows.ts` followerCount) and the purge's delete
    // seek it, where `follows_pk` leads with the follower.
    index("follows_followee").on(t.followeeId),
  ],
);

/**
 * When a follower last rang a runner's bell (D-168): one row per pair, so
 * a follow within 30 days of the last ring says nothing, and an unfollow
 * and refollow does not ring twice. `notification_id` is the `subject_id`
 * of the bell row the follow joined, which a group's count reads. Kept
 * when the follow is undone; both sides go with an account.
 */
export const followNotices = /*#__PURE__*/ sqliteTable(
  "follow_notices",
  {
    followeeId: text("followee_id").notNull(),
    followerId: text("follower_id").notNull(),
    notificationId: text("notification_id").notNull(),
    rungAt: integer("rung_at").notNull(),
  },
  (t) => [
    uniqueIndex("follow_notices_pair").on(t.followeeId, t.followerId),
    // A group's size: the follows that joined one bell row.
    index("follow_notices_notification").on(t.notificationId),
    // The purge's other side: a deleted runner's rings on others' bells.
    index("follow_notices_follower").on(t.followerId),
  ],
);

export const reactions = /*#__PURE__*/ sqliteTable(
  "reactions",
  {
    entryId: text("entry_id").notNull(),
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["useful"] })
      .notNull()
      .default("useful"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("reactions_pk").on(t.entryId, t.userId),
    // A runner's own marks, deleted when their account is purged (#1338).
    index("reactions_user").on(t.userId),
  ],
);

export const notifications = /*#__PURE__*/ sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    // Nullable: a kind may have no subject.
    // NOTE: SQLite treats NULLs as distinct in a UNIQUE index, so the
    // notifications_dedupe key does NOT dedupe subject-less kinds — those
    // must be guarded at the call site.
    subjectId: text("subject_id"),
    body: text("body").notNull(),
    // What the row opens when that is not its subject: the filer's garment
    // for a correction's outcome, the follower for a follow (R48·129f,
    // R48·131c). Null for every other kind, and for a grouped follow row,
    // which opens the runner's own profile.
    linkId: text("link_id"),
    read: integer("read", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe").on(t.userId, t.kind, t.subjectId),
    index("notifications_user_read").on(t.userId, t.read),
    // The daily Strava prune's read (task 127, STR-10): reminders of one
    // kind older than a cutoff. Without it the prune scans the table.
    index("notifications_kind_created").on(t.kind, t.createdAt),
  ],
);

/**
 * The days a runner was sent a Strava reminder email, one row per runner
 * per day of theirs, written in the batch that marks the email sent. "At
 * most one a day" reads it when a reminder lands and again when the email
 * is due, so a second debt racing the first cannot send twice. `day` is
 * the runner's calendar day; `covered_until` is for the next day's count.
 * The daily Strava prune deletes rows after a week.
 */
export const reminderEmailDays = /*#__PURE__*/ sqliteTable(
  "reminder_email_days",
  {
    userId: text("user_id").notNull(),
    day: text("day").notNull(),
    coveredUntil: integer("covered_until").notNull(),
  },
  (t) => [
    uniqueIndex("reminder_email_days_user_day").on(t.userId, t.day),
    // The prune's read: rows older than a cutoff.
    index("reminder_email_days_covered_until").on(t.coveredUntil),
  ],
);

export const stravaConnections = /*#__PURE__*/ sqliteTable(
  "strava_connections",
  {
    userId: text("user_id").primaryKey(),
    athleteId: text("athlete_id").notNull(),
    // The only token kept (D-54), and only to revoke the grant: on
    // disconnect, account deletion and deauthorization. `/oauth/revoke`
    // takes it, and it does not expire until rotated. The access token and
    // its expiry are never stored — nothing here reads activity data.
    refreshToken: text("refresh_token").notNull(),
    // When this grant was made, epoch seconds (task 127). A deauthorization
    // event older than this is about an earlier grant, and must not delete
    // a runner's newer connection. NULL on rows made before the column.
    connectedAt: integer("connected_at"),
  },
  (t) => [
    // One Strava athlete maps to at most one user. Otherwise the webhook's
    // athlete -> user lookup would pick between two accounts arbitrarily
    // and remind the wrong person.
    uniqueIndex("strava_connections_athlete").on(t.athleteId),
  ],
);

/**
 * Transactional outbox for Strava grant revocations.
 *
 * Disconnecting writes to two systems and no transaction spans both, so
 * the intent is written in the same batch as the local delete: a queue
 * failure after a bare delete would leave a live grant nobody knows about.
 * The row is deleted once Strava confirms, so one still here is a
 * revocation that has not happened yet, for the digest to re-dispatch.
 */
export const stravaRevocations = /*#__PURE__*/ sqliteTable(
  "strava_revocations",
  {
    id: text("id").primaryKey(),
    createdAt: integer("created_at").notNull(),
    // What the drain revokes with (task 127, STR-2), copied from the
    // connection row, which is already gone by the time this exists. A
    // refresh token does not expire until it is rotated — which nothing
    // does once the connection row is gone.
    refreshToken: text("refresh_token").notNull(),
    // When a revoke job last set out to call Strava with this row (#1834,
    // design 380), so a reconnect handed the same token knows one may be on
    // its way. Never cleared: it ages out (`REVOKE_LEASE_SECONDS`), and it
    // stops no other delivery. NULL until a job takes the row.
    claimedAt: integer("claimed_at"),
  },
);

/**
 * The generic transactional outbox (law 8c): work owed to another system,
 * written in the same `db.batch()` as the D1 change that created the debt.
 *
 * `kind` + `payload` are a wire format between deploys (law 9), parsed by
 * `outboxMessageSchema` in lib/sql/outbox.ts. The UNIQUE pair makes a
 * second enqueue of the same debt one row. A row here is work not yet
 * confirmed done: the hourly or daily drain, by kind, re-drives what is
 * left, backing off by `next_attempt_at` and counting `attempts`.
 *
 * `strava_revocations` above stays apart on purpose (D-177).
 */
export const outbox = /*#__PURE__*/ sqliteTable(
  "outbox",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    payload: text("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    createdAt: integer("created_at").notNull(),
    // Task 126 (PR #119 review): when an email row's send landed, and the
    // id the sender gave it. Written in one statement right after the
    // send, before the delete — a row that has it was sent, and the drain
    // deletes it rather than sending again.
    sentAt: integer("sent_at"),
    messageId: text("message_id"),
  },
  (t) => [
    uniqueIndex("outbox_kind_dedupe").on(t.kind, t.dedupeKey),
    // The drainer's read: due rows of one kind, oldest first.
    index("outbox_kind_due").on(t.kind, t.nextAttemptAt),
  ],
);

export const processedWebhookEvents = /*#__PURE__*/ sqliteTable(
  "processed_webhook_events",
  {
    objectId: text("object_id").notNull(),
    aspectType: text("aspect_type").notNull(),
    eventTime: integer("event_time").notNull(),
  },
  (t) => [
    uniqueIndex("webhook_events_pk").on(t.objectId, t.aspectType, t.eventTime),
    // The daily Strava prune deletes keys older than a week by event time.
    index("webhook_events_time").on(t.eventTime),
  ],
);

/**
 * The jobs the system stopped retrying, for the Desk's Today. Written by
 * whatever gave up, in the same batch as the status it marks; deleted when
 * a later try succeeds, or by the operator's Retry or Drop.
 *
 * UNIQUE on `(kind, subject_id)`, so a job that gives up again adds to its
 * row and `first_failed_at` stays. `reason` is the last failure in words;
 * `raw_error` is the error as thrown, when the writer had one.
 */
export const gaveUp = /*#__PURE__*/ sqliteTable(
  "gave_up",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: GAVE_UP_KINDS }).notNull(),
    subjectId: text("subject_id").notNull(),
    reason: text("reason").notNull(),
    rawError: text("raw_error"),
    tries: integer("tries").notNull(),
    firstFailedAt: integer("first_failed_at").notNull(),
    lastFailedAt: integer("last_failed_at").notNull(),
  },
  (t) => [
    uniqueIndex("gave_up_kind_subject").on(t.kind, t.subjectId),
    index("gave_up_last_failed").on(t.lastFailedAt),
  ],
);

export const cronCheckpoints = /*#__PURE__*/ sqliteTable("cron_checkpoints", {
  cronName: text("cron_name").primaryKey(),
  lastRunAt: integer("last_run_at").notNull(),
});

export const imports = /*#__PURE__*/ sqliteTable(
  "imports",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    r2Key: text("r2_key").notNull(),
    status: text("status", {
      enum: ["pending", "processing", "done", "failed", "duplicate"],
    })
      .notNull()
      .default("pending"),
    failureReason: text("failure_reason"),
    runId: text("run_id"),
    createdAt: integer("created_at").notNull(),
    // Law 8b's key: minted when the form mounts and resent on every retry.
    // Null for a row no form made.
    idempotencyKey: text("idempotency_key"),
    // The Garmin activity this import fetched (plan 160). NULL for a file
    // the runner uploaded. The run it lands is `source = 'garmin'`.
    garminActivityId: text("garmin_activity_id"),
    // The `claimId` of the queue message this row belongs to: written when a
    // delivery claims it, or by the Desk's Retry for the message it sends. A
    // redelivery takes back a `processing` row only where this is its own, so
    // it cannot take one another message is working. Left as it is when the
    // import concludes, since nothing reads it then.
    claimedBy: text("claimed_by"),
  },
  (t) => [
    uniqueIndex("imports_idempotency").on(t.userId, t.idempotencyKey),
    // One import per Garmin activity per runner: an activity picked twice
    // finds the first and does not fetch it again.
    uniqueIndex("imports_garmin_activity").on(t.userId, t.garminActivityId),
    // A run's import: the weather retry joins on it (#1566), and without
    // this SQLite builds an automatic index over every import each time.
    index("imports_run").on(t.runId),
    // The daily re-send of imports nothing picked up, oldest first (#1338).
    index("imports_pending")
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * A report filed by one user against one thing; `subjectType` says what
 * `subjectId` points at.
 *
 * The UNIQUE index is the auto-hide mechanism: the threshold is N reports
 * from *distinct* users, so a user's second report of a subject is refused
 * here (law 8b), and counting rows is counting people.
 */
export const reports = /*#__PURE__*/ sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    reporterId: text("reporter_id").notNull(),
    subjectType: text("subject_type", {
      enum: ["entry", "photo", "profile", "product"],
    }).notNull(),
    subjectId: text("subject_id").notNull(),
    // Read from the report sheets' tables (R-77, #413): W1's reasons and a
    // profile's (R55·214). Plain text in SQLite, so a new value needs no
    // migration.
    reason: text("reason", { enum: storedReportReasons() }).notNull(),
    note: text("note"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    // One report per person per subject. Not a dedupe convenience: it is
    // what makes a COUNT(*) over this table a count of distinct reporters.
    uniqueIndex("reports_one_per_reporter").on(
      t.reporterId,
      t.subjectType,
      t.subjectId,
    ),
    // The auto-hide count, and the reviewer's "what else was said about
    // this" read. Both filter on the subject, so the subject leads.
    index("reports_subject").on(t.subjectType, t.subjectId),
    // The 3-year sweep (D-131, design 150): reports filed before its line.
    index("reports_created").on(t.createdAt),
  ],
);

/**
 * A request to remove an intimate image shared without consent, from
 * someone who may have no account (D-117): the TAKE IT DOWN Act's
 * signed-out path.
 *
 * A request whose link is ours hides it at once unless `holdState` says
 * otherwise, and a Decline gives it back; an operator decides by `dueAt`,
 * 48 hours on. `subjectType`/`subjectId` are NULL when `location` is not
 * one of our links, so the operator still sees it. Kept for 3 years after
 * the decision (D-131).
 *
 * `idempotencyKey` is law 8b's; with no account to scope it to, it is
 * scoped to the requester's address.
 */
export const takedownRequests = /*#__PURE__*/ sqliteTable(
  "takedown_requests",
  {
    id: text("id").primaryKey(),
    requesterEmail: text("requester_email").notNull(),
    // The typed full name the Act accepts as an electronic signature.
    signature: text("signature").notNull(),
    location: text("location").notNull(),
    subjectType: text("subject_type", { enum: ["entry", "photo"] }),
    subjectId: text("subject_id"),
    description: text("description"),
    status: text("status", { enum: ["pending", "removed", "declined"] })
      .notNull()
      .default("pending"),
    declineReason: text("decline_reason"),
    dueAt: integer("due_at").notNull(),
    createdAt: integer("created_at").notNull(),
    resolvedAt: integer("resolved_at"),
    resolvedBy: text("resolved_by"),
    idempotencyKey: text("idempotency_key").notNull(),
    // Design 137's abuse limits. Additive and nullable: a request filed
    // before them has none. A NULL `hold_state` is not read as "held".
    // Who asked, as one key per inbox (`requesterKey`).
    requesterKey: text("requester_key"),
    // HMAC of the visitor's IP under TAKEDOWN_SECRET; NULL without it.
    ipKey: text("ip_key"),
    // What filing decided: hid it, waits for the requester's confirm, the
    // site-wide valve was shut, or the requester is blocked.
    holdState: text("hold_state", {
      enum: ["held", "confirm", "valve", "blocked"],
    }),
    // When it held its subject — at filing, or at the confirm: one a hold
    // moves, or one already out of public view (hidden by a report or a
    // request, or removed under a copyright hold). A pending request with
    // it pins its subject against an Approve.
    heldAt: integer("held_at"),
    // SHA-256 of the confirm link's token, minted when a receipt is sent.
    confirmTokenHash: text("confirm_token_hash"),
    confirmedAt: integer("confirmed_at"),
    // Round 37 #59g: who posted it, as the requester typed it, normalised
    // to a handle's shape. Not checked against anyone: it is a lead for
    // the operator, not a subject.
    posterUsername: text("poster_username"),
    // When a request that hid nothing alerted every operator one by one:
    // the hour's allowance of such alerts counts these.
    alertedAt: integer("alerted_at"),
    // When it moved its subject out of public view: the hide valve counts
    // these, one per subject newly hidden.
    hidAt: integer("hid_at"),
  },
  (t) => [
    uniqueIndex("takedown_requests_idempotency").on(
      t.requesterEmail,
      t.idempotencyKey,
    ),
    // Review's section: pending requests, soonest due first.
    index("takedown_requests_status_due").on(t.status, t.dueAt),
    // The cap: this requester's open requests, by either key.
    index("takedown_requests_requester_status").on(t.requesterKey, t.status),
    index("takedown_requests_ip_status").on(t.ipKey, t.status),
    // The valve: what newly hid a subject in the last hour.
    index("takedown_requests_hid_at").on(t.hidAt),
    // The alerts of requests that hid nothing, in the last hour.
    index("takedown_requests_alerted_at").on(t.alertedAt),
    // The busy-hour email's count: every request filed in the last hour
    // (R62·349; owner, 2026-12-01).
    index("takedown_requests_created_at").on(t.createdAt),
    // The confirm link's lookup.
    uniqueIndex("takedown_requests_confirm_token").on(t.confirmTokenHash),
    // The 3-year sweep (D-131, design 150): requests decided before its
    // line. A pending request has no `resolved_at`.
    index("takedown_requests_resolved").on(t.resolvedAt),
  ],
);

/**
 * Requesters an operator blocked from `/takedown` (design 137): an email
 * key (`requesterKey`) or an IP key. A blocked request is still recorded
 * and still gets its receipt, and hides nothing and alerts nobody.
 * Additive: a new table.
 */
export const takedownBlocks = /*#__PURE__*/ sqliteTable("takedown_blocks", {
  key: text("key").primaryKey(),
  kind: text("kind", { enum: ["email", "ip"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  createdBy: text("created_by").notNull(),
});

/**
 * One row per thing awaiting a human, not one per report — three reports
 * about the same entry are one decision. `status` is the claim column
 * (law 2): a decision settles the row only while it is still open and
 * unchanged since it was read, so of two open tabs only one resolves it.
 */
export const reviewQueue = /*#__PURE__*/ sqliteTable(
  "review_queue",
  {
    id: text("id").primaryKey(),
    // `garment`: a garment's photo, named by the garment's id. Never reported,
    // so only the classifier, the D-147 fingerprint hold and the stuck-photo
    // sweep put one here.
    subjectType: text("subject_type", {
      enum: ["entry", "photo", "profile", "product", "garment"],
    }).notNull(),
    subjectId: text("subject_id").notNull(),
    // Why it is here: reports crossed the threshold, or the classifier
    // flagged it. `fingerprint`: a new photo matched one removed as an
    // intimate image (D-147). `unscreened` and `missing_file`: a photo
    // still pending 24 hours after upload (D-157). Those last two are not
    // hold causes: no breaker counts them and no burst release approves
    // them.
    source: text("source", {
      enum: REVIEW_SOURCES,
    }).notNull(),
    status: text("status", {
      enum: ["pending", "reviewing", "approved", "removed"],
    })
      .notNull()
      .default("pending"),
    resolvedBy: text("resolved_by"),
    resolvedAt: integer("resolved_at"),
    // When a person last approved it. Kept when the row is re-opened, where
    // `resolved_at` is cleared: only reports filed after it count toward
    // hiding the subject again (owner, 2026-11-21). Null when no Approve
    // was recorded, which counts every report. Additive.
    approvedAt: integer("approved_at"),
    // When a reviewer claimed it; null unless claimed. `reviewing` is a
    // lock held by a browser tab, which can close or crash, so this is
    // what lets the stale-claim sweep release it.
    claimedAt: integer("claimed_at"),
    createdAt: integer("created_at").notNull(),
    // When it last went in front of a person: set on the insert and again
    // on every reopen, which keeps `created_at`. What the hold breakers
    // count an hour of (design 164), so a re-hide counts as a hold. Null
    // only on a row from before the column, as `created_at` was copied in.
    openedAt: integer("opened_at"),
    // How a report's opening went, for the reports breaker: 1 when the breaker
    // let it hide the subject, 2 when a reason that hides at once hid it
    // without asking the breaker, 0 when it only queued it. The breaker counts
    // 1, and null, which is a row from before the column or an opening that
    // was not a report's.
    hid: integer("hid"),
  },
  (t) => [
    // One open decision per subject; a second trigger updates rather than
    // stacking a duplicate in front of the reviewer.
    uniqueIndex("review_queue_subject").on(t.subjectType, t.subjectId),
    // The stale-claim sweep's only query: rows still `reviewing`, oldest
    // claim first.
    index("review_queue_claimed").on(t.status, t.claimedAt),
    // The queue page's and the digest's reads of pending rows, oldest
    // first.
    index("review_queue_status_created").on(t.status, t.createdAt),
    // The 3-year sweep (D-131, design 150): decisions made before its
    // line. An open row has no `resolved_at`.
    index("review_queue_resolved").on(t.resolvedAt),
    // The hold breakers (design 164): one cause's openings since a time.
    index("review_queue_source_opened").on(t.source, t.openedAt),
  ],
);

/**
 * A record of an operator looking at who reported something (D-164),
 * written in the same batch that reads the reporters, so the names cannot
 * be read without the record. No foreign key to `review_queue`: the row
 * stands whether or not the queue row is later swept.
 */
export const reviewAudit = /*#__PURE__*/ sqliteTable(
  "review_audit",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    action: text("action", { enum: ["opened_reporters"] }).notNull(),
    reviewId: text("review_id").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("review_audit_subject").on(t.subjectType, t.subjectId),
    index("review_audit_actor").on(t.actorId, t.createdAt),
    // The 3-year sweep (D-131), as for the decisions it sits beside.
    index("review_audit_created").on(t.createdAt),
  ],
);

/**
 * Domains product URLs may not point at. Seeded with link shorteners and
 * redirectors; the review flow adds the rest. Stored in `siteOf`'s form:
 * the host, lowercased, without a leading `www.`, never the full URL.
 */
export const domainDenylist = /*#__PURE__*/ sqliteTable("domain_denylist", {
  domain: text("domain").primaryKey(),
  addedBy: text("added_by").notNull(),
  reason: text("reason"),
  createdAt: integer("created_at").notNull(),
});

/**
 * Where a product link landed when enrichment read it, if not on its own
 * domain (R-176, design 171). `url` is the link exactly as typed, which is
 * how a garment and its product hold it; `landed_domain` is in the same
 * form as `domain_denylist.domain`.
 *
 * A landing, not a verdict: the denylist still decides at every read, so
 * a link whose landing is denied later goes too, and one whose landing is
 * un-denied comes back. Read and written only by `modules/safety`.
 */
export const linkLandings = /*#__PURE__*/ sqliteTable("link_landings", {
  url: text("url").primaryKey(),
  landedDomain: text("landed_domain").notNull(),
  checkedAt: integer("checked_at").notNull(),
});

/**
 * What the classifier said about one photo, kept separately from the
 * photo's `screen_status` so a threshold can be re-tuned against real
 * scores after launch without re-classifying anything.
 *
 * `scores` is the per-category scores as JSON, parsed from the
 * classifier's response before it is written. A quarantine's snapshot
 * copies it with the row; nothing parses it on read.
 */
export const photoScreenings = /*#__PURE__*/ sqliteTable(
  "photo_screenings",
  {
    id: text("id").primaryKey(),
    photoScope: text("photo_scope", { enum: ["entry", "garment"] }).notNull(),
    photoId: text("photo_id").notNull(),
    model: text("model").notNull(),
    scores: text("scores").notNull(),
    // `review`: the photo stays visible and a person is asked to look
    // anyway. `held_back`: a flag the classifier breaker held back; the
    // photo stayed `pending`, and the row tells the stuck sweep (D-157)
    // that the screener did answer. It hid nothing, so the breaker's share
    // leaves it out, while the quiet line counts it as a flag.
    decision: text("decision", {
      enum: ["pass", "review", "flag", "held_back"],
    }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("photo_screenings_photo").on(t.photoScope, t.photoId),
    // The classifier breaker's share and the digest's quiet line (design
    // 164): screenings since a time, and how many were each decision.
    index("photo_screenings_created").on(t.createdAt, t.decision),
  ],
);

/**
 * A block: `blockerId` no longer sees `blockedId`, and vice versa (W2's
 * copy promises both directions). Distinct from a ban, which is ours;
 * a block is the runner's own and is never announced.
 *
 * Deliberately NOT read by the conditions aggregate: W2 states that a
 * blocked runner's verdicts still count in the anonymous numbers, because
 * those name nobody.
 */
export const blocks = /*#__PURE__*/ sqliteTable(
  "blocks",
  {
    blockerId: text("blocker_id").notNull(),
    blockedId: text("blocked_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("blocks_pk").on(t.blockerId, t.blockedId),
    // The reverse direction is a query too: "who has blocked me" filters
    // my content out of their feed, and without this it is a table scan.
    index("blocks_blocked").on(t.blockedId),
  ],
);

/**
 * What a person at the Desk did to someone's content, and why: the audit a
 * DMCA takedown needs, and the record the EU DSA's statement of reasons is
 * written from. The one row not the Desk's is `withdrawn`, whose actor is
 * the owner.
 *
 * A subject can be acted on more than once (banned, unbanned, banned
 * again), so nothing here is unique but the id. `subjectOwnerId` is the
 * runner the action was taken against, kept so their notice and any later
 * appeal can find it after the subject itself is gone.
 */
export const moderationActions = /*#__PURE__*/ sqliteTable(
  "moderation_actions",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    // `keep`: the Desk kept an account flagged after an intimate-image
    // removal (D-161). `withdrawn`: the owner deleted a photo under an
    // intimate-image review, which keeps its fingerprint and flags the
    // account (design 232; owner, 2026-11-16). A text enum with no CHECK,
    // so no migration.
    action: text("action", {
      enum: [
        "remove",
        "quarantine",
        "takedown",
        "ban",
        "unban",
        "rename",
        "keep",
        "withdrawn",
        "ncmec_report",
      ],
    }).notNull(),
    // `garment`: a garment's photo, by the garment's id (design 157).
    subjectType: text("subject_type", {
      enum: ["entry", "photo", "profile", "garment"],
    }).notNull(),
    subjectId: text("subject_id").notNull(),
    subjectOwnerId: text("subject_owner_id"),
    // Why: for removed content, the rule's statement and then any notice; for
    // an account action, the sentence its writer gives.
    reason: text("reason").notNull(),
    // Where a quarantined object was moved to; null for everything else.
    preservedKey: text("preserved_key"),
    createdAt: integer("created_at").notNull(),
    // The run a removed entry or photo was on (R-140), read before the
    // delete, so the author's run can say where the thing was. Null for a
    // profile action and for every row written before this column.
    runId: text("run_id"),
  },
  (t) => [
    index("moderation_actions_subject").on(t.subjectType, t.subjectId),
    index("moderation_actions_owner").on(t.subjectOwnerId, t.createdAt),
    // The run's removals, for its author's page.
    index("moderation_actions_run").on(t.runId),
    // The 3-year sweep (D-131, design 150): actions taken before its line.
    index("moderation_actions_created").on(t.createdAt),
    // The removals that flag a runner, which the Desk counts and lists
    // (#1338). Partial, and only for a query that writes this list out
    // (`account-flags.ts`): a full index on `action` drew reads of one
    // subject, one run or one runner away from their own.
    index("moderation_actions_action")
      .on(t.action, t.createdAt)
      .where(sql`${t.action} IN ('remove', 'takedown', 'withdrawn')`),
  ],
);

/**
 * The fingerprints of photos removed as intimate images shared without
 * consent (D-147), kept after the photo so a re-upload is caught. Written
 * in the batch that takes the photo down, or in which its owner deletes it
 * while it is under that review; read by every kit-photo and garment-photo
 * upload; swept 3 years on with the audit row it names (D-131).
 *
 * No unique key on the fingerprint: two removals of one picture are two
 * records, and each goes on its own clock. No foreign key either: the
 * audit row is swept in the same batch, after this.
 */
export const removedFingerprints = /*#__PURE__*/ sqliteTable(
  "removed_fingerprints",
  {
    id: text("id").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    // The photo it was: a kit photo's id, or a garment's for its photo
    // (design 157), so Review's REMOVED tile can name it (round 41 #84).
    // The photo itself is gone. Null on rows kept before this column.
    photoId: text("photo_id"),
    // The Remove, takedown or owner's withdrawal that kept it.
    moderationActionId: text("moderation_action_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    // The 3-year sweep. The upload check reads every row (no index seeks
    // on a distance), and the table holds only removed images.
    index("removed_fingerprints_created").on(t.createdAt),
  ],
);

/**
 * A copyright takedown's 30 days (D-130): the material is hidden, not
 * deleted, so a counter-notice can put it back (17 U.S.C. §512(g)(2)(C)).
 * The daily sweep restores on `restore_at`, or deletes on `purge_at` with
 * no counter-notice; a court action stops both (D-146).
 *
 * `status` is the claim; `purging` is a delete owed, and re-driven. The
 * partial unique index keeps a subject to one live hold. No foreign keys:
 * strikes are counted after the subject is gone.
 */
export const copyrightHolds = /*#__PURE__*/ sqliteTable(
  "copyright_holds",
  {
    id: text("id").primaryKey(),
    // The takedown's audit row: who, what, and the notice.
    moderationActionId: text("moderation_action_id").notNull(),
    subjectType: text("subject_type", { enum: ["entry", "photo"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    ownerId: text("owner_id").notNull(),
    entryId: text("entry_id").notNull(),
    status: text("status", {
      enum: ["hidden", "restored", "purging", "purged"],
    }).notNull(),
    hiddenAt: integer("hidden_at").notNull(),
    purgeAt: integer("purge_at").notNull(),
    // The Desk's "Counter-notice received", and the 12th weekday after it.
    counterNoticeAt: integer("counter_notice_at"),
    counterNoticeBy: text("counter_notice_by"),
    restoreAt: integer("restore_at"),
    // The Desk's "Court action filed", which cancels the restore and holds
    // the material past `purge_at` until the case ends (D-146).
    courtActionAt: integer("court_action_at"),
    courtActionBy: text("court_action_by"),
    // Who ended that hold with "Case over: delete" or "Case over: restore";
    // `status` says which, `settled_at` when.
    caseClosedBy: text("case_closed_by"),
    // When the sweep restored or purged it.
    settledAt: integer("settled_at"),
  },
  (t) => [
    uniqueIndex("copyright_holds_action").on(t.moderationActionId),
    uniqueIndex("copyright_holds_live_subject")
      .on(t.subjectType, t.subjectId)
      .where(sql`${t.status} IN ('hidden', 'purging')`),
    // The Desk's list and the purge, by date; the restore, by its day.
    index("copyright_holds_status_purge").on(t.status, t.purgeAt),
    index("copyright_holds_status_restore").on(t.status, t.restoreAt),
    // A runner's strikes.
    index("copyright_holds_owner").on(t.ownerId),
    // The 3-year sweep (D-131, design 150): holds settled before its line.
    index("copyright_holds_status_settled").on(t.status, t.settledAt),
  ],
);

/**
 * A Remove or a non-copyright Take it down of material a live copyright
 * or litigation hold kept (owner, 2026-11-21): one row per take-down, the
 * moderation action's id as its key. The bytes stay while any live hold
 * is on the kit; no hold's end gives back a subject a row names, or a
 * photo whose kit a row names; and the daily sweep deletes the subject
 * once no live hold is on its kit, then the row once its subject is gone.
 */
export const heldTakeDowns = /*#__PURE__*/ sqliteTable(
  "held_take_downs",
  {
    actionId: text("action_id").primaryKey(),
    subjectType: text("subject_type", { enum: ["entry", "photo"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    // The kit the subject is, or is on, and its runner.
    entryId: text("entry_id").notNull(),
    ownerId: text("owner_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    // The give-back's check: is this subject, or this photo's kit, taken
    // down.
    index("held_take_downs_subject").on(t.subjectType, t.subjectId),
  ],
);

/**
 * Suspected CSAM, held for the owner's report to NCMEC (D-70). A
 * quarantine deletes the entry or photo from every table a read touches,
 * which hides it at once from everyone with no filter to forget, and
 * moves what it was here first: the rows as they stood, the uploader, and
 * where the bytes were copied to.
 *
 * **Locked and admin-only.** No runner-facing read joins this table, and
 * its reads (`modules/safety`) refuse anyone but an admin. Only recording
 * the NCMEC report and the purge change a row. `retainUntil` is a year
 * after the quarantine, or a year after that report when later; the daily
 * digest purges on it. No foreign keys, on purpose: deleting the account
 * must not take the evidence with it.
 */
export const quarantinedContent = /*#__PURE__*/ sqliteTable(
  "quarantined_content",
  {
    id: text("id").primaryKey(),
    // The audit row that records who quarantined it and why.
    moderationActionId: text("moderation_action_id").notNull(),
    // `garment`: a garment's photo, by the garment's id (design 157).
    subjectType: text("subject_type", {
      enum: ["entry", "photo", "garment"],
    }).notNull(),
    subjectId: text("subject_id").notNull(),
    uploaderId: text("uploader_id").notNull(),
    // Null for a garment's photo, which is on no entry.
    entryId: text("entry_id"),
    // JSON: the entry row, its items, its tags and its photos' screenings,
    // as they stood — or, for a garment's photo, the garment's row and its
    // screenings.
    entrySnapshot: text("entry_snapshot").notNull(),
    // JSON: each photo row, where its bytes were copied to, and when R2
    // says they were uploaded.
    photosSnapshot: text("photos_snapshot").notNull(),
    quarantinedAt: integer("quarantined_at").notNull(),
    retainUntil: integer("retain_until").notNull(),
    // When the operator recorded the CyberTipline report (C12). A report
    // is a request to preserve for a year after it (18 U.S.C.
    // §2258A(h)(1)), so recording one moves `retainUntil` to at least a
    // year past this. Null until reported.
    ncmecReportedAt: integer("ncmec_reported_at"),
    // CyberTipline's id for that report, when the operator gives it.
    ncmecReportId: text("ncmec_report_id"),
    // JSON: who uploaded it, as the account stood at the quarantine: email,
    // username, creation time, and each session's times, IP address and
    // browser, never its token. 18 U.S.C. §2258A(h)(2) asks for it with the
    // report; kept here so the account purge cannot take it. Null where the
    // account was already gone.
    uploaderSnapshot: text("uploader_snapshot"),
  },
  (t) => [
    // No query is served by the first: the admin read puts unreported records
    // first, so it sorts every row. The purge reads due rows by the second.
    index("quarantined_content_quarantined").on(t.quarantinedAt),
    index("quarantined_content_retain").on(t.retainUntil),
    // The 3-year sweep (D-131, design 150) keeps an audit row while a
    // record still names it.
    index("quarantined_content_action").on(t.moderationActionId),
  ],
);
