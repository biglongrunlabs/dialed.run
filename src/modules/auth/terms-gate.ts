/**
 * `requireUserId`'s whole decision (ACC-6, ACC-9), with the session handed
 * in so a test can import it, which `./require-user` cannot be.
 *
 * **Gated by function, never by request method.** TanStack's default
 * method is `GET`, and during a server render the request is the *page's*
 * `GET`, so a `POST` function a loader calls would walk past a gate that
 * read the method. Every server function that calls `requireUserId` needs
 * the current terms, reads and writes alike; the root's gate already shows
 * a runner who is behind the prompt, and a stale tab's refused call opens
 * it too (D-96).
 *
 * **The exempt are named, by calling a different gate**
 * (`requireUserIdBeforeTerms`, `requireSignedInSince`,
 * `checkCurrentPassword`, `requireUserIdWhileLeaving`).
 * `test/architecture/terms-exempt.node.test.ts` holds which functions may, both
 * ways. Sign-out is Better Auth's own endpoint and never passes here.
 *
 * **One round trip.** Each gate's seeks go in one `db.batch()`.
 *
 * **The verification gate is this one plus the address** (D-113):
 * `confirmedUserId`, behind `verifiedUserId`. Refusal order: no session,
 * leaving, behind on the terms, unconfirmed, system account. The terms come
 * before the address because confirming would not let a runner who is behind
 * through anyway.
 *
 * **Read once per request** (#565, design 334). A gate's rows are held by
 * runner until the request writes to core (`requestCache`). A stronger
 * gate's rows serve a weaker gate: the same seeks on the same primary, read
 * after the request's last write (D-123). A weaker gate's rows never serve a
 * stronger one. The decision is made afresh each time, and `pinPrimary` and
 * the bookmark offer run each time too.
 */
import type { drizzle } from "drizzle-orm/d1";

import {
  currentTermsVersion,
  latestAcceptanceOf,
  termsStandingOf,
} from "../account/terms";
import { emailConfirmationRead } from "../account/verification";
import {
  offerRunnerBookmark,
  pinPrimary,
  requestCache,
} from "../../lib/sql/d1-session";
import {
  AccountLeavingError,
  EmailUnconfirmedError,
  SystemAccountError,
  TermsNotAcceptedError,
} from "./auth-error";
import { storedBookmarkOf } from "./d1-bookmark";
import { deletionClaimOf, standingFrom } from "./leaving-gate";
import { systemAccountOf } from "./system-account";
import {
  optionalUserIdFrom,
  userIdOrThrow,
  type SessionWithUser,
} from "./session-user";

type Db = ReturnType<typeof drizzle>;

interface AgreedRows {
  readonly claim: Parameters<typeof standingFrom>[0];
  readonly latest: number | undefined;
  readonly stored: string | null | undefined;
}

interface ConfirmedRows extends AgreedRows {
  readonly isConfirmed: boolean | undefined;
  readonly isSystem: boolean;
}

/**
A runner's gate rows as held for the request, each gate's apart.
*/
const heldAgreed = /*#__PURE__*/ requestCache<Promise<AgreedRows>>();
const heldConfirmed = /*#__PURE__*/ requestCache<Promise<ConfirmedRows>>();

async function readAgreedRows(db: Db, userId: string): Promise<AgreedRows> {
  const [[claim], [latest], [stored]] = await db.batch([
    deletionClaimOf(db, userId),
    latestAcceptanceOf(db, userId),
    storedBookmarkOf(db, userId),
  ]);
  return { claim, latest: latest?.version, stored: stored?.value };
}

/**
 * Five seeks, one batch: the fourth is the runner's stored D1 bookmark
 * (design 143).
 */
async function readConfirmedRows(
  db: Db,
  userId: string,
): Promise<ConfirmedRows> {
  const [[claim], [latest], [confirmation], [stored], [system]] =
    await db.batch([
      deletionClaimOf(db, userId),
      latestAcceptanceOf(db, userId),
      emailConfirmationRead(db, userId),
      storedBookmarkOf(db, userId),
      systemAccountOf(db, userId),
    ]);
  return {
    claim,
    latest: latest?.version,
    stored: stored?.value,
    isConfirmed: confirmation?.isConfirmed,
    isSystem: system?.value === true,
  };
}

/**
The terms gate's rows: the verification gate's if held, else its own, held or read now and held.
*/
function agreedRows(db: Db, userId: string): Promise<AgreedRows> {
  return (
    heldConfirmed.get(userId) ??
    heldAgreed.heldOr(userId, () => readAgreedRows(db, userId))
  );
}

/**
The verification gate's rows: its own held ones, or read now and held. The terms gate's never serve it.
*/
function confirmedRows(db: Db, userId: string): Promise<ConfirmedRows> {
  return heldConfirmed.heldOr(userId, () => readConfirmedRows(db, userId));
}

/**
 * The refusals both gates share, from the rows they read: leaving, then
 * behind on the terms.
 */
function agreedRefusal(
  claim: Parameters<typeof standingFrom>[0],
  latest: number | undefined,
  current: number | undefined,
): Error | undefined {
  if (standingFrom(claim) !== "active") return new AccountLeavingError();
  if (termsStandingOf(latest, current).state === "behind") {
    return new TermsNotAcceptedError();
  }
  return undefined;
}

function refuseUnlessAgreed(
  claim: Parameters<typeof standingFrom>[0],
  latest: number | undefined,
  current: number | undefined,
): void {
  const refusal = agreedRefusal(claim, latest, current);
  if (refusal !== undefined) throw refusal;
}

/**
 * The signed-in runner's id — or `AuthRequiredError` with no session,
 * `AccountLeavingError` for an account set to be deleted, and
 * `TermsNotAcceptedError` for a runner behind on the published terms.
 * `current` is the published version, `undefined` while none is (D-93),
 * when nobody is behind.
 */
export async function agreedUserId(
  db: Db,
  session: SessionWithUser | null,
  current: number | undefined = currentTermsVersion(),
): Promise<string> {
  const userId = userIdOrThrow(session);
  const { claim, latest, stored } = await agreedRows(db, userId);
  offerRunnerBookmark(userId, stored);
  refuseUnlessAgreed(claim, latest, current);
  return userId;
}

/**
 * What the verification gate refuses this runner with, or `undefined`
 * when it lets them through: leaving, behind on the terms, then an
 * address not confirmed — or no account row, which is a runner who is
 * gone — and last a system account (design 193), which never writes
 * what others see.
 */
async function confirmationRefusal(
  db: Db,
  userId: string,
  current: number | undefined,
): Promise<Error | undefined> {
  const rows = await confirmedRows(db, userId);
  offerRunnerBookmark(userId, rows.stored);
  return (
    agreedRefusal(rows.claim, rows.latest, current) ??
    addressRefusal(rows.isConfirmed) ??
    (rows.isSystem ? new SystemAccountError() : undefined)
  );
}

function addressRefusal(isConfirmed: boolean | undefined): Error | undefined {
  return isConfirmed === true ? undefined : new EmailUnconfirmedError();
}

/**
 * `verifiedUserId`'s whole decision: `agreedUserId`'s refusals, then
 * `EmailUnconfirmedError` for an address not confirmed or no account row,
 * then `SystemAccountError` for an account the service runs.
 */
export async function confirmedUserId(
  db: Db,
  session: SessionWithUser | null,
  current: number | undefined = currentTermsVersion(),
): Promise<string> {
  const userId = userIdOrThrow(session);
  // The gate for writes other runners can see (D-113) is also the one
  // whose writes depend on other runners' state: a block, an audience, a
  // ban. From here the request reads the primary (D-123, design 143).
  pinPrimary("core");
  const refusal = await confirmationRefusal(db, userId, current);
  if (refusal !== undefined) throw refusal;
  return userId;
}

/**
 * The viewer `confirmedUserId` would let through, or `undefined` for
 * anyone it would refuse, signed out included: for a door that answers
 * "no" as not-found (D-113 Q5), such as the Desk's.
 * `optionalVerifiedUserId`'s whole decision.
 */
export async function confirmedViewerId(
  db: Db,
  session: SessionWithUser | null,
  current: number | undefined = currentTermsVersion(),
): Promise<string | undefined> {
  const userId = optionalUserIdFrom(session);
  if (userId === undefined) return undefined;
  const refusal = await confirmationRefusal(db, userId, current);
  return refusal === undefined ? userId : undefined;
}
