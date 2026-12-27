/**
 * Which network a `/takedown` request came from, as a key for the abuse
 * limits (design 137). Whose request it is, is its address's inbox
 * (`inboxKey`, in `ops/limits`, which the account purge forgets by too).
 */
import { hmacKey } from "../../../lib/hmac-key";
import { visitorAddress } from "../../../lib/visitor-address";

const encoder = new TextEncoder();

/**
 * The key `ipKey` signs with: the secret itself, never extractable.
 * Exported for its own test — nothing else here hands the key out.
 */
export async function ipSigningKey(secret: string): Promise<CryptoKey> {
  return hmacKey(secret, ["sign"]);
}

/**
 * The visitor's IP as a key (design 137): HMAC-SHA-256 under
 * `TAKEDOWN_SECRET`, hex, of the address's network (`visitorAddress`,
 * SA-M11). Keyed because a plain hash of an IPv4 address is
 * undone by trying all four billion; the raw address is never stored.
 * `undefined` without the secret or the address — the cap then counts the
 * email key alone.
 */
export async function ipKey(
  ip: string | undefined,
  secret: string | undefined,
): Promise<string | undefined> {
  if (ip === undefined || secret === undefined || secret === "") return;
  const key = await ipSigningKey(secret);
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(visitorAddress(ip)),
  );
  return [...new Uint8Array(signed)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
