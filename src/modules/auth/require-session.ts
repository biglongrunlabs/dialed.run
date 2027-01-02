/**
 * The route-loader half of the auth gate: a redirect, where
 * `requireUserId` throws. No route hand-rolls it.
 *
 * Apart from ./functions because `@tanstack/react-start` does not resolve
 * inside the vitest workers pool, so a decision in the file that calls
 * `createServerFn` could not be tested.
 */
import { redirect } from "@tanstack/react-router";

import { returnPathOf } from "../../lib/return-path";

/**
 * The session, or a redirect to sign-in. Returns a non-null session so a
 * loader can use the result directly instead of re-narrowing after the
 * guard.
 *
 * `location` is the page being guarded — the loader's `location` — and
 * rides along as log-in's `redirect`, so signing in lands the runner where
 * they were going rather than on home. `returnPathOf` decides what of it
 * goes in the URL: path and search, and nothing at all for a page log-in
 * may not return to.
 */
export function requireSignedIn<Session extends { user: { id: string } }>(
  session: Session | null,
  location: Readonly<{ pathname: string; searchStr: string }>,
): Session {
  if (session === null) {
    throw redirect({
      to: "/auth/login",
      search: { redirect: returnPathOf(location) },
    });
  }
  return session;
}

/**
 * The gate as route context: a loader that needs the viewer reads
 * `context.viewerId` rather than asking for the session a second time.
 * `getSession` is passed in so a test can import this file.
 */
export async function viewerContext(
  getSession: () => Promise<{ user: { id: string } } | null>,
  location: Readonly<{ pathname: string; searchStr: string }>,
): Promise<{ viewerId: string }> {
  return { viewerId: requireSignedIn(await getSession(), location).user.id };
}
