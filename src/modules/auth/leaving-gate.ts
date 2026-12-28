/**
 * A runner whose account is set to be deleted, refused by the server itself
 * (ACC-9): a client can go round the root route's redirect, and what it saved
 * after a purge step would outlive the account.
 *
 * - **`requireUserId`** refuses a runner with any `account_deletions` row,
 *   reads and writes alike. What the week still allows goes through
 *   `keepableUserId`: "Keep your account?", and the API's sign-out and account
 *   gate.
 * - **Session creation** refuses a runner whose purge has started
 *   (`deletionGate`). The purge's claim deletes their sessions in the batch
 *   that starts it, and the gate reads again once the session exists: either
 *   that batch runs after the insert and deletes it, or the second read sees
 *   the purge. So no session survives `purge_started_at`.
 *
 * Here, not in `modules/account`, which owns the table: auth already imports
 * account, so the reverse would be a cycle.
 */
import type { BetterAuthPlugin } from "better-auth";
import { BASE_ERROR_CODES } from "better-auth";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import type { PrimaryCoreDb } from "../../env";
import { session as sessions } from "../../db/schema-auth";
import { accountDeletions } from "../../db/schema-core";
import { AccountLeavingError, AuthRequiredError } from "./auth-error";

type Db = ReturnType<typeof drizzle>;

/**
 * Where an account stands: in use, inside its deletion's week, or being
 * purged.
 */
export type Standing = "active" | "leaving" | "purging";

export async function standingOf(db: Db, userId: string): Promise<Standing> {
  const [claim] = await deletionClaimOf(db, userId);
  return standingFrom(claim);
}

/**
 * The runner's deletion claim, if any, unsent — a seek on the table's
 * primary key, so at most one row and no `LIMIT` to say so — for the one
 * auth gate to batch with the terms read (`./terms-gate`).
 */
export function deletionClaimOf(db: Db, userId: string) {
  return db
    .select({ purgeStartedAt: accountDeletions.purgeStartedAt })
    .from(accountDeletions)
    .where(eq(accountDeletions.userId, userId));
}

/**
The standing a deletion claim (or none) means.
*/
export function standingFrom(
  claim: { readonly purgeStartedAt: number | null } | undefined,
): Standing {
  if (claim === undefined) return "active";
  return claim.purgeStartedAt === null ? "leaving" : "purging";
}

/**
 * The runner, while their account is not set to be deleted, and
 * `AccountLeavingError` otherwise: for the gates that do not ask about the
 * terms. `requireUserId` reads the same standing in `./terms-gate`.
 */
export async function activeUserId(db: Db, userId: string): Promise<string> {
  if ((await standingOf(db, userId)) !== "active") {
    throw new AccountLeavingError();
  }
  return userId;
}

/**
 * What a runner inside the week may still do: keep the account, and on the API
 * sign out or ask where the account stands. Once the purge has started the
 * account is as good as gone, so they are nobody (`AuthRequiredError`), as a
 * runner with no session is.
 */
export async function keepableUserId(db: Db, userId: string): Promise<string> {
  if ((await standingOf(db, userId)) === "purging") {
    throw new AuthRequiredError();
  }
  return userId;
}

/**
 * The refusal is log-in's own "wrong email or password": a purged account's
 * page says only "This runner isn't here." (D-82), and "being deleted" would
 * tell whoever typed the address what the page will not.
 */
function signInRefused(): APIError {
  return APIError.from(
    "UNAUTHORIZED",
    BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD,
  );
}

export function deletionGate(db: PrimaryCoreDb): BetterAuthPlugin {
  return {
    id: "deletion-gate",
    init: () => ({
      options: {
        databaseHooks: {
          session: {
            create: {
              before: async (session: { userId: string }) => {
                if ((await standingOf(db, session.userId)) !== "purging") {
                  return;
                }
                throw signInRefused();
              },
              after: async (session: { id: string; userId: string }) => {
                if ((await standingOf(db, session.userId)) !== "purging") {
                  return;
                }
                await db.delete(sessions).where(eq(sessions.id, session.id));
                throw signInRefused();
              },
            },
          },
        },
      },
    }),
  };
}
