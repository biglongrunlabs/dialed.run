/**
 * A token row's 200, made conditional (design 346 §Endpoints): its
 * `ETag` is the body's SHA-256, and a request whose `If-None-Match`
 * names it is answered 304 with no body. It saves the transfer and the
 * caller's parse, not the reads: the answer is made before it is known
 * to be unchanged.
 *
 * `If-None-Match` is compared weakly (RFC 9110 §13.1.2), so the `W/`
 * form the edge's compression makes of a tag still matches, and `*`
 * matches whatever is here.
 */
import { base64Url } from "../../lib/base64url";

/**
Whether `ifNoneMatch` names `etag`: any member of its list, weak or not, or `*`.
*/
export function isEtagMatch(
  ifNoneMatch: string | null | undefined,
  etag: string,
): boolean {
  // No header reads as "null" or "undefined", and neither is a tag.
  return String(ifNoneMatch)
    .split(",")
    .map((member) => member.trim().replace(/^W\//u, ""))
    .some((member) => member === etag || member === "*");
}

/**
 * `sent`, which carries its `ETag`, or the 304 that stands for it when
 * the caller already holds that tag. Ask it only of an answer this caller
 * may have: a refusal comes first, whatever tag was sent.
 */
export async function unlessHeld(
  sent: Response,
  ifNoneMatch: string | null | undefined,
): Promise<Response> {
  if (!isEtagMatch(ifNoneMatch, String(sent.headers.get("etag")))) return sent;
  await sent.body?.cancel();
  const headers = new Headers(sent.headers);
  headers.delete("content-type");
  return new Response(undefined, { status: 304, headers });
}

/**
 * `sent` with its `ETag`, or the 304 that stands for it when the caller
 * already holds that body. Anything but a 200 is `sent` as it is.
 */
export async function conditional(
  sent: Response,
  ifNoneMatch: string | null,
): Promise<Response> {
  if (sent.status !== 200) return sent;
  const body = await sent.clone().arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", body);
  const etag = `"${base64Url(new Uint8Array(digest))}"`;
  sent.headers.set("etag", etag);
  return unlessHeld(sent, ifNoneMatch);
}
