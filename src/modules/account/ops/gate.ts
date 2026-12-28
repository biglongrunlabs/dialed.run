/**
 * The app's root gate (design 378): what must happen before a runner can
 * use the app, for the web's root load and the app's `/v1/account/gate`.
 */
import { eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { accountDeletions } from "../../../db/schema-core";
import { hasRowWhere } from "../../../lib/sql/keyed-read";
import { profileOf } from "../handles";
import { currentTermsVersion, termsStanding } from "../terms";

type Db = ReturnType<typeof drizzle>;

/**
 * What the root route needs to know about this visitor before any page.
 *
 * The browser remembers only "has-handle" (`gateOnHandle`): a claimed handle
 * is never cleared, while the other answers end when the runner acts. It
 * also means the terms were current when asked; newer ones make that untrue,
 * and the first refusal forgets the memo (`ui/terms-refusal`, D-96).
 *
 * - "signed-out": never sent to O0, which needs a session and would loop.
 * - "leaving" outranks the rest: signing in never cancels a deletion
 *   silently, so "Keep your account?" comes first.
 * - "needs-terms" comes before O0, because claiming a handle is refused to a
 *   runner who is behind. Nobody is behind while no terms are published
 *   (D-93).
 * - "renamed": a moderator renamed the runner, who has not yet picked again
 *   or kept the placeholder. After the terms, since Save is a claim.
 */
export type HandleGate =
  | "signed-out"
  | "needs-handle"
  | "has-handle"
  | "leaving"
  | "needs-terms"
  | "renamed";

/**
 * The gate's answer, with whom it is about: the browser keys what it
 * remembers to that runner (`lib/browser/session-memo`), so a sign-in as someone
 * else in another tab is never answered from this one's memo.
 */
export type HandleGateAnswer =
  | SignedInGateAnswer
  | { readonly gate: "signed-out"; readonly userId: undefined };

interface SignedInGateAnswer {
  readonly gate: Exclude<HandleGate, "signed-out">;
  readonly userId: string;
}

export async function handleGate(
  db: Db,
  userId: string,
  currentTerms?: number,
): Promise<SignedInGateAnswer>;
export async function handleGate(
  db: Db,
  userId: string | undefined,
  currentTerms?: number,
): Promise<HandleGateAnswer>;
export async function handleGate(
  db: Db,
  userId: string | undefined,
  currentTerms: number | undefined = currentTermsVersion(),
): Promise<HandleGateAnswer> {
  if (userId === undefined) return { gate: "signed-out", userId };
  const [isLeaving, terms, profile] = await Promise.all([
    hasRowWhere(
      db,
      accountDeletions,
      accountDeletions.userId,
      eq(accountDeletions.userId, userId),
    ),
    termsStanding(db, userId, currentTerms),
    profileOf(db, userId),
  ]);
  if (isLeaving) return { gate: "leaving", userId };
  if (terms.state === "behind") return { gate: "needs-terms", userId };
  if (profile?.usernameResetReason != undefined)
    return { gate: "renamed", userId };
  return {
    gate: profile?.username == undefined ? "needs-handle" : "has-handle",
    userId,
  };
}
