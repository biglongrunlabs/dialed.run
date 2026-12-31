/**
 * Better Auth's core tables, read and written by its Drizzle adapter.
 * Hand-written to match better-auth's own field list
 * (`dist/db/get-schema.mjs`).
 */
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const user = /*#__PURE__*/ sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
    image: text("image"),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [
    uniqueIndex("user_email").on(t.email),
    // The Desk's runner list, newest first (#565): without it each page
    // scans every account and sorts them.
    index("user_created_at").on(t.createdAt),
  ],
);

export const session = /*#__PURE__*/ sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    token: text("token").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("session_token").on(t.token),
    // Better Auth deletes an expired row only when someone presents it;
    // the daily sweep of the rest (`sweepExpiredAuthRows`) reads by this.
    index("session_expires_at").on(t.expiresAt),
    // A runner's sessions, newest first: the live-session cap reads them
    // on every sign-in, and a ban's or deletion's delete by `user_id`.
    index("session_user_id").on(t.userId, t.createdAt),
  ],
);

export const account = /*#__PURE__*/ sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [
    // Every sign-in finds the runner's account by its owner, and so does the
    // delete that follows the user's (#1338).
    index("account_user_id").on(t.userId),
  ],
);

export const verification = /*#__PURE__*/ sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [
    // Better Auth reads a password reset's row by `identifier`. Not
    // unique: its documented schema does not promise it.
    index("verification_identifier").on(t.identifier),
    // The hourly sweep deletes by expiry (`sweepExpiredStates`).
    index("verification_expires_at").on(t.expiresAt),
  ],
);

/**
 * Better Auth's rate-limit counters, one row per key (the client address
 * and the path). In D1 rather than in memory so every isolate shares the
 * count: an in-memory counter restarts with each isolate. The shape is
 * better-auth's `rateLimit` model; `last_request` is epoch milliseconds.
 */
export const rateLimit = /*#__PURE__*/ sqliteTable(
  "rate_limit",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    lastRequest: integer("last_request").notNull(),
  },
  (t) => [
    uniqueIndex("rate_limit_key").on(t.key),
    // Better Auth deletes rows older than its longest window with a
    // `last_request <` sweep; without this that sweep scans the table.
    index("rate_limit_last_request").on(t.lastRequest),
  ],
);
