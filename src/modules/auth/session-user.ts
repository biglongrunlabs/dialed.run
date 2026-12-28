/**
 * What the auth reads decide about a session, with the session handed in
 * rather than fetched: `require-user.ts` imports
 * `@tanstack/react-start/server`, which does not resolve inside the vitest
 * workers pool, so a decision there could not be tested.
 */
import { AuthRequiredError } from "./auth-error";

/**
 * The part of a session `userIdOrThrow` and `optionalUserIdFrom` read.
 * Deliberately structural: naming the rest of better-auth's own session
 * type here would be a second copy of it.
 */
export interface SessionWithUser {
  readonly user: { readonly id: string };
}

/**
 * The signed-in user's id, or `AuthRequiredError` — the single
 * unauthenticated signal every module's server functions raise.
 */
export function userIdOrThrow(session: SessionWithUser | null): string {
  if (session === null) throw new AuthRequiredError();
  return session.user.id;
}

/**
 * The signed-in user's id, or `undefined` when nobody is signed in: for
 * surfaces readable signed out, which need the viewer to decide
 * visibility, not to gate entry.
 */
export function optionalUserIdFrom(
  session: SessionWithUser | null,
): string | undefined {
  return session?.user.id;
}

/**
 * The session's own id, or `undefined` when nobody is signed in — for a
 * change that signs every *other* session out and keeps this one.
 */
export function sessionIdFrom(
  session: { readonly session: { readonly id: string } } | null,
): string | undefined {
  return session?.session.id;
}

/**
 * Who is signed in and when this session was made (epoch seconds), or
 * `AuthRequiredError` — for a change that trusts a recent sign-in in place
 * of a password (ACC-9: deleting an account made with Google).
 */
export function signedInSince(
  session: {
    readonly user: { readonly id: string };
    readonly session: { readonly createdAt: Date };
  } | null,
): { userId: string; signedInAt: number } {
  if (session === null) throw new AuthRequiredError();
  return {
    userId: session.user.id,
    signedInAt: Math.floor(session.session.createdAt.getTime() / 1000),
  };
}
