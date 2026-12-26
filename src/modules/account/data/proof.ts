/**
 * The proof a change to the account asks for beyond the session: the current
 * password. Delete account also takes a recent sign-in from an account with
 * no password; a new read token never does.
 */
import type { drizzle } from "drizzle-orm/d1";

import type { PrimaryCoreDb } from "../../../env";
import { changedSinceLoaded } from "../../../lib/seen-revision";
import { keyedTarget, type CreateKind } from "../../ops/create-keys";
import type { PasswordCheck } from "../verification";
import { ownAccountView } from "./account-view";

type Db = ReturnType<typeof drizzle>;

/**
 * How recent a Google sign-in must be to stand in for a password (round
 * 27 #14: "Google-only: the field is replaced by 'Continue with Google'
 * to re-authenticate").
 */
export const FRESH_SIGN_IN_S = 10 * 60;

export interface ProofAsked {
  readonly userId: string;
  /**
  What the sheet's field held — absent for an account with no password.
  */
  readonly currentPassword: string | undefined;
  /**
   * Whether it is this account's password, within the limit on tries —
   * `auth`'s `checkCurrentPassword`, wired by the server function.
   */
  readonly checkPassword: (password: string) => Promise<PasswordCheck>;
  /**
  When this request's session was made, in epoch seconds.
  */
  readonly signedInAt: number;
}

export type ProofRefusal =
  | { readonly status: "wrong-password" }
  | { readonly status: "password-limited"; readonly until: number }
  | { readonly status: "reauth" };

/**
 * `undefined` when `kind`'s change is proved; otherwise why not. For a
 * new token a fresh sign-in is never proof: an account with no password
 * is refused as changed since its caller read that it has one, which is
 * the only way to reach here without one.
 */
async function proofRefusal(
  db: Db,
  asked: ProofAsked,
  kind: CreateKind,
  now: number,
): Promise<ProofRefusal | undefined> {
  const { hasPassword } = await ownAccountView(db, asked.userId);
  if (!hasPassword) {
    if (kind === "api_token") throw changedSinceLoaded();
    const age = now - asked.signedInAt;
    return age <= FRESH_SIGN_IN_S ? undefined : { status: "reauth" };
  }
  const check = await asked.checkPassword(asked.currentPassword ?? "");
  if (check.status === "own") return undefined;
  return check.status === "wrong"
    ? { status: "wrong-password" }
    : { status: "password-limited", until: check.until };
}

/**
 * The proof, then the press's key (law 8b). A repeat is proved again before
 * it is answered: `repeat` turns the first press's target into its answer.
 */
export async function provedPress<Repeat>(
  db: PrimaryCoreDb,
  asked: ProofAsked & { readonly idempotencyKey: string },
  kind: CreateKind,
  steps: Readonly<{
    now: number;
    repeat: (
      db: PrimaryCoreDb,
      userId: string,
      target: string,
    ) => Promise<Repeat>;
  }>,
): Promise<
  | ProofRefusal
  | Repeat
  | {
      readonly status: "proved";
      readonly keyed: Readonly<{
        userId: string;
        kind: CreateKind;
        key: string;
      }>;
    }
> {
  const refused = await proofRefusal(db, asked, kind, steps.now);
  if (refused !== undefined) return refused;
  const keyed = { userId: asked.userId, kind, key: asked.idempotencyKey };
  const answered = await keyedTarget(db, keyed);
  return answered === undefined
    ? { status: "proved", keyed }
    : steps.repeat(db, asked.userId, answered);
}
