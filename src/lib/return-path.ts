/**
 * A way back, carried in a URL: a path on this site, and never the auth
 * pages themselves. Both `modules/auth` (log-in's `redirect`) and
 * `modules/account` (`from` on the terms and leaving pages) read one, so the
 * rule lives here rather than in either module.
 */
import { z } from "zod";

import { textUpTo } from "./sized";

/**
 * **Same-origin by resolution, not by spelling**, because an open redirect
 * on a log-in page is the textbook phishing aid. A pattern over the raw
 * string cannot keep up with what a URL parser forgives: `//evil.example`
 * is protocol-relative, `/\evil.example` is the same once a browser
 * normalises the backslash, and `/\t/evil.example` is the same again once
 * the parser strips the tab. So the path is resolved against an origin
 * and kept only if it is still on that origin — and, before that, anything
 * a parser would quietly rewrite is refused outright: control characters,
 * and slashes or backslashes spelled as escapes.
 */
function origin() {
  return "https://dialed.invalid";
}

/**
 * Tab, newline and every other control character (Unicode's `Cc`: C0, DEL
 * and C1), all of which a URL parser strips, rejects or percent-encodes.
 */
function control() {
  return /\p{Cc}/u;
}

/**
 * `%2F` and `%5C`: the URL parser leaves them encoded, and a later decode (a
 * router's) would turn them into a slash or backslash.
 */
function encodedSeparator() {
  return /%(?:2f|5c)/iu;
}

/**
 * An escape that could spell part of `auth`. A router decodes
 * `/%61uth/login` to `/auth/login` before it matches, and the URL parser
 * leaves it encoded, so the loop rule decodes before it looks. Every
 * letter of `auth`, in either case, is a two-decimal-digit escape
 * (`%41`–`%75`), so decimal digits are exactly what this needs; a slash
 * spelled `%2F` never gets here, refused as `encodedSeparator()`.
 */
function encodedByte() {
  return /%\d\d/gu;
}

function decodeLetters(pathname: string): string {
  return pathname.replaceAll(encodedByte(), (escape) =>
    String.fromCodePoint(Number.parseInt(escape.slice(1), 16)),
  );
}

/**
 * Never back into the auth pages, judged on the path a router would match
 * rather than on the spelling: `/./auth/login`, `/feed/../auth/login`,
 * `/%61uth/login` and `/AUTH/login` (TanStack matches routes
 * case-insensitively) are all log-in, and a log-in that returns to log-in
 * is a loop. A segment, not a prefix: `/authors` is somewhere else.
 */
function isAuthPage(pathname: string): boolean {
  const matched = decodeLetters(pathname).toLowerCase();
  return matched === "/auth" || matched.startsWith("/auth/");
}

/**
 * The path a router would land on, or `undefined` when that is not
 * somewhere log-in may send a runner.
 *
 * **The normalised path is what is kept, never the spelling it came in.**
 * `/.//evil.example/x` resolves on this origin, but to the pathname
 * `//evil.example/x` — and handed raw to anything that builds a
 * `Location` from it, that is protocol-relative. So the resolved pathname
 * is judged, a leading `//` is refused, and what comes back is the
 * resolved `pathname + search`. A path the parser cannot resolve at all
 * (`//` with no host) is refused too, rather than thrown.
 */
function resolveOnSite(path: string): string | undefined {
  if (!URL.canParse(path, origin())) return undefined;
  const url = new URL(path, origin());
  return url.origin === origin() &&
    !url.pathname.startsWith("//") &&
    !isAuthPage(url.pathname)
    ? `${url.pathname}${url.search}`
    : undefined;
}

/**
 * Longer than any page on this site, and short enough that a way back is
 * never a payload. Also the most a Google press may name as either of its
 * return paths (`auth/social-body.ts`).
 */
export const MAX_RETURN_PATH = 2048;

/**
 * The longest a resolved path can be: nine characters for each one
 * typed, which is what a character outside ASCII becomes once the
 * parser has escaped it. So no path the first bound takes is refused by
 * this one.
 */
const RESOLVED_PATH_MAX = 18_432;

export function returnPathSchema() {
  return (
    z
      .string()
      .max(MAX_RETURN_PATH)
      .startsWith("/")
      .refine((path) => !control().test(path) && !encodedSeparator().test(path))
      // A refused path resolves to `undefined`, which the pipe turns away.
      .transform(resolveOnSite)
      .pipe(textUpTo(RESOLVED_PATH_MAX))
  );
}

/**
 * Where a sign-in lands when no way back was carried, or the one carried was
 * refused: home.
 */
export function defaultLanding() {
  return "/";
}

/**
 * The page a gate is turning someone away from, as log-in's way back: path and
 * search, never the origin or the hash. `undefined` when log-in may not return
 * there (an auth page, say). Every redirect to log-in takes its `redirect`
 * from here, so the rule is written once.
 */
export function returnPathOf(
  location: Readonly<{ pathname: string; searchStr: string }>,
): string | undefined {
  const parsed = returnPathSchema().safeParse(
    `${location.pathname}${location.searchStr}`,
  );
  return parsed.success ? parsed.data : undefined;
}

/**
 * Where a sign-in goes: the carried way back, or `defaultLanding()`. Parsed
 * again at the point of use, however the value got here, so a hostile
 * `redirect` falls back to home rather than leaving the site.
 */
export function landingAfterSignIn(redirect: unknown): string {
  const parsed = returnPathSchema().safeParse(redirect);
  return parsed.success ? parsed.data : defaultLanding();
}
