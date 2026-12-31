/**
 * `throw redirect(...)` as a function that returns `never`, so a caller's
 * control flow knows it does not come back. The generics mirror
 * `redirect()` itself, so callers keep compile-time route and param checks.
 */
import type {
  AnyRouter,
  RedirectOptions,
  RegisteredRouter,
} from "@tanstack/react-router";
import { redirect } from "@tanstack/react-router";

import { ulidSchema } from "../../lib/ids";
import { returnPathOf } from "../../lib/return-path";

import type { ProfileAtHandle } from "./following";

export function redirectTo<
  TRouter extends AnyRouter = RegisteredRouter,
  const TTo extends string | undefined = undefined,
  const TFrom extends string = string,
  const TMaskFrom extends string = TFrom,
  const TMaskTo extends string = "",
>(options: RedirectOptions<TRouter, TFrom, TTo, TMaskFrom, TMaskTo>): never {
  throw redirect(options);
}

/**
 * The signed-in gate a route's `beforeLoad` calls. Here rather than written
 * in each route, because a test cannot import a route file.
 */
export function requireSignedIn<T extends { user: { id: string } }>(
  session: T | null,
  location: Readonly<{ pathname: string; searchStr: string }>,
): T {
  // The guarded page rides along as log-in's way back, so a link to an
  // entry or a profile opened signed out lands there after signing in.
  if (session === null) {
    redirectTo({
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

/**
Back to the feed for anything the viewer may not see, or that is not there.
The two are deliberately the same answer: telling someone a private entry
exists is most of what they wanted to know.
*/
export function orBackToFeed<T>(value: T | undefined): T {
  if (value === undefined) redirectTo({ to: "/feed" });
  return value;
}

/**
The viewer's own handle goes to G: H would offer them a Follow on themself.

Everything else is a page to render. Never send `gone` to the feed or
anywhere else: `profileAtHandle` gives that one answer to a deleted
account's handle, a handle nobody held and a runner the viewer may not see,
and treating any of them differently would say a runner is behind the handle.
*/
export function orHandlePage(
  found: ProfileAtHandle,
): Exclude<ProfileAtHandle, { kind: "own" }> {
  if (found.kind === "own") redirectTo({ to: "/feed/me" });
  return found;
}

/**
H by id's answer: the runner's `/feed/u/<handle>`, or the feed for one the
viewer may not see, or who has no handle yet (null until O0).
*/
export function toHandlePage(
  profile: { username: string | null } | undefined,
): never {
  const handle = orBackToFeed(orBackToFeed(profile).username ?? undefined);
  return redirectTo({ to: "/feed/u/$handle", params: { handle } });
}

/**
 * `/feed/u/<segment>` also takes a runner's id, and redirects it to the
 * handle they hold now. A handle is at most 20 characters, so it is never
 * read as an id: Better Auth's 32 letters and digits, or a ULID's 26.
 */
export async function toHandleWhenId(
  segment: string,
  handleOf: (
    userId: string,
  ) => Promise<{ username: string | null } | undefined>,
): Promise<void> {
  const isId =
    /^[\dA-Za-z]{32}$/u.test(segment) || ulidSchema.safeParse(segment).success;
  if (isId) toHandlePage(await handleOf(segment));
}
