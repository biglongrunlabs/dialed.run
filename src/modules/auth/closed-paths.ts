/**
 * Better Auth's routed endpoints that the app answers 404 (`disabledPaths`):
 * actions the app does through its own server functions, with its own
 * checks, or does not do at all, so HTTP is no second way to do them. Only
 * the router reads this list, so `auth.api.changePassword` and
 * `auth.api.verifyPassword` still work on the server.
 *
 * `test/auth/closed-paths.test.ts` fails on a routed path that is neither
 * here nor on its allow-list, so an endpoint a Better Auth upgrade mounts
 * is a decision, not a default.
 *
 * A parameterised route cannot be closed here, because the router compares
 * the request's own path with this list. `./auth-route` never serves
 * `/reset-password/:token`, and serves `/callback/:id` only for a
 * configured provider.
 */
import { CHANGE_PASSWORD_PATH } from "./breached-password";

export const CLOSED_AUTH_PATHS: readonly string[] = [
  // Ours, with the per-runner count on tries (R-124).
  CHANGE_PASSWORD_PATH,
  // Checked from the server only (`./password-check`), inside that count.
  "/verify-password",
  // The app confirms addresses with its own links (`modules/account`).
  "/verify-email",
  "/send-verification-email",
  // Change email and Delete account are the app's (`modules/account`).
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  // The profile is the app's (`user_profiles`), not Better Auth's user row.
  "/update-user",
  // Google is a way to sign in, not an account to manage from the browser.
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
  // Sign out everywhere is the one session control (`/revoke-sessions`).
  "/list-sessions",
  "/revoke-session",
  "/revoke-other-sessions",
  "/update-session",
];
