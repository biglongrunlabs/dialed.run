/**
 * The device's time zone, carried to the server in a cookie: pages render on
 * the server, which cannot ask the browser for its zone. The head script
 * (`lib/browser/time-zone`) writes it on every page view, so a first view,
 * before the cookie exists, still reads UTC.
 */
import { isTimeZone } from "./dates";

/**
 * The cookie's name. Not `__Host-`: that prefix needs `Secure`, which a
 * page on plain http (the dev server) cannot write.
 */
export function zoneCookie() {
  return "dialed_tz";
}

/**
 * A year (the owner, 2026-12-05), renewed on every page view.
 */
export const ZONE_COOKIE_MAX_AGE_S = 31_536_000;

/**
 * The device's zone from a `Cookie` header, or none. A trust boundary: the
 * value is the browser's to write, so it is kept only if `Intl` accepts it.
 * A zone `Intl` refuses would throw at render, on every screen that shows
 * a time. The value is the zone as written, never escaped: an IANA name is
 * letters, digits, `/`, `_`, `+` and `-`, which a cookie value carries.
 */
export function zoneFromCookieHeader(
  cookieHeader: string | null,
): string | undefined {
  const prefix = `${zoneCookie()}=`;
  const pair = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (pair === undefined) return undefined;
  const zone = pair.slice(prefix.length);
  return isTimeZone(zone) ? zone : undefined;
}
