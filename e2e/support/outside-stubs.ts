import type { IncomingMessage, ServerResponse } from "node:http";

import { bodyOf } from "./request-body";

/**
 * Two services the suite used to ask for real, answered on this machine
 * (#2438) by the stub server every e2e server has
 * (`e2e/garmin/stub-server.ts`).
 */

/**
 * Strava's `POST /oauth/revoke`, which the journey's disconnect calls. It
 * answers as Strava documents: 200 with no body, "whether or not the token
 * was found", and a refusal for a caller that names no app or no token, so
 * a disconnect that stopped sending either is a failed one here too.
 */
export async function answerStravaRevoke(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await bodyOf(request);
  const isApp = request.headers.authorization?.startsWith("Basic ") === true;
  if (!isApp) {
    response.writeHead(401).end();
    return;
  }
  const token = new URLSearchParams(body).get("token") ?? "";
  response.writeHead(token === "" ? 400 : 200).end();
}

/**
Five characters of a password's hash: all a range request carries.
*/
const RANGE_PREFIX = /^[\dA-F]{5}$/u;

const PADDING_ROWS = 20;

/**
A padding row's suffix: 35 hex characters, as a real row's is.
*/
const SUFFIX_LENGTH = 35;

/**
 * The breached-password range API: every range holds padding rows only,
 * whose count of 0 the app never matches, so every password in the suite
 * is one no breach lists. `prefix` is what follows the range's path.
 */
export function answerRange(prefix: string, response: ServerResponse): void {
  if (!RANGE_PREFIX.test(prefix)) {
    response.writeHead(400).end();
    return;
  }
  const rows = Array.from(
    { length: PADDING_ROWS },
    (_, row) =>
      `${row.toString(16).toUpperCase().padStart(SUFFIX_LENGTH, "0")}:0`,
  );
  response.setHeader("content-type", "text/plain");
  response.end(rows.join("\r\n"));
}
