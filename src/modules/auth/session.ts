/**
 * The web's session, for every reader: the auth gates, the root's
 * `getSession` and `signedInQuery`, and the raw route handlers that hand
 * `sessionFromRequest` the `Request` they hold. Nothing else calls
 * `auth.api.getSession` for it, so each request reads it once.
 */
import { auth } from "./instance";
import { sessionReader } from "./session-once";

export const requestSession = /*#__PURE__*/ sessionReader("cookie", (headers) =>
  auth.api.getSession({ headers }),
);

export function sessionFromRequest(request: Request) {
  return requestSession(request.headers);
}
