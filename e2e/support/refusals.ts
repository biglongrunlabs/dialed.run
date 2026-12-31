import type { IncomingMessage, ServerResponse } from "node:http";

import { bodyOf } from "./request-body";

/**
 * What the app's server was refused (#2438). `src/lib/outbound.ts` tells
 * the stub server of each request it would not send off this machine, and
 * the test that ran then reads the list, and fails on anything in it
 * (`./outside-requests.ts`).
 */

/**
The most refusals kept between two reads: enough to name what is wrong.
*/
export const REFUSALS_MAX = 50;

/**
 * The stand-in's `/refused`: a POST adds one, a GET hands the list back
 * and empties it. What it was sent is handed back as it came, for the
 * reader to parse.
 */
export function refusalList(): (
  request: IncomingMessage,
  response: ServerResponse,
) => Promise<void> {
  const refusals: string[] = [];
  return async (request, response) => {
    if (request.method === "GET") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(refusals.splice(0)));
      return;
    }
    const body = await bodyOf(request);
    if (body !== undefined && refusals.length < REFUSALS_MAX) {
      refusals.push(body);
    }
    response.writeHead(body === undefined ? 413 : 204).end();
  };
}
