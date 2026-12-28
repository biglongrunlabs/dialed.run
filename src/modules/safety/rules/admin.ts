/**
 * Who may review: the one admin gate.
 *
 * **A secret, not a column** (owner, 2026-09-15): a privilege that lives in a
 * deploy is harder to change by accident than one in a row. Adding an admin is
 * a deploy.
 */
import { env } from "../../../env";
import { rowIdSchema } from "../../../lib/ids";

/**
 * Thrown when a non-admin reaches an admin surface. Not `AuthRequiredError`,
 * which invites a sign-in: that would loop a signed-in stranger.
 */
export class AdminRequiredError extends Error {
  constructor() {
    super("admin only");
  }
}

export function isAdminRequired(error: unknown): error is AdminRequiredError {
  return error instanceof AdminRequiredError;
}

/**
 * The configured admin ids. Read on every call: a module-scope read of `env`
 * breaks the client-bundle rule.
 *
 * Unset or empty yields no admins, so it fails closed. An entry that is no
 * row's id names no account, so nothing is owed or mailed to it.
 */
export function adminUserIds(): readonly string[] {
  const configured: unknown = env.ADMIN_USER_IDS;
  return typeof configured === "string"
    ? configured
        .split(",")
        .map((id) => id.trim())
        .filter((id) => rowIdSchema.safeParse(id).success)
    : [];
}

export function isAdmin(userId: string): boolean {
  return adminUserIds().includes(userId);
}

/**
 * The gate. Returns the id so a caller can use it as the reviewer stamp
 * without asking twice.
 */
export function requireAdmin(userId: string): string {
  if (!isAdmin(userId)) throw new AdminRequiredError();
  return userId;
}
