import { requestCache } from "../../lib/sql/d1-session";

/**
 * The session, read once per request (#565, design 334), however many
 * gates and readers ask.
 *
 * Keyed by the credential its side reads a session from (design 370
 * §A3): the `cookie` header on the web's side, whose instance has no
 * bearer plugin, and `authorization` on the API's, whose gate hands its
 * instance that header alone. A request without it is not held: Better
 * Auth answers it with no session without reading D1. Held until the
 * request writes to core (`requestCache`), so nothing a request changes is
 * read stale after it.
 *
 * A session revoked elsewhere while this request runs still lets the rest
 * of the request through, as a revocation landing just after a gate's own
 * read would; the next request reads the session again. Better Auth's
 * `cookieCache` would stretch that to minutes, so it stays off.
 *
 * Apart from `./session`, which builds the instance, so a test can hand in
 * the read.
 */
export function sessionReader<S>(
  credential: "cookie" | "authorization",
  read: (headers: Headers) => Promise<S>,
): (headers: Headers) => Promise<S> {
  const held = requestCache<Promise<S>>();
  return (headers) => {
    const presented = headers.get(credential);
    return presented === null
      ? read(headers)
      : held.heldOr(presented, () => read(headers));
  };
}
