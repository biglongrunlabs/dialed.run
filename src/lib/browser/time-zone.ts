/**
 * The device's time zone, in a cookie the server can read. A classic inline
 * script for the `<head>`, run on every page view, which renews the cookie.
 * `Secure` only on https, since the dev server's plain http could not write
 * it. Anything that throws leaves no cookie, and the server reads UTC.
 */
import { zoneCookie, ZONE_COOKIE_MAX_AGE_S } from "../zone-cookie";

// The cookie's name and `=`, as a JavaScript string literal.
const COOKIE_START = JSON.stringify(`${zoneCookie()}=`);

export const ZONE_HEAD_SCRIPT = `try{var z=new Intl.DateTimeFormat().resolvedOptions().timeZone;if(z)document.cookie=${COOKIE_START}+z+"; Path=/; Max-Age=${String(ZONE_COOKIE_MAX_AGE_S)}; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}catch(e){}`;
