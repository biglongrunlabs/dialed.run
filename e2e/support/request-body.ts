import type { IncomingMessage } from "node:http";

/**
The most a stand-in reads of one request: many times any the app sends it.
*/
const BODY_MAX_CHARACTERS = 65_536;

/**
 * What the app posted to a stand-in, or `undefined` past the most one
 * holds. The rest is read and dropped, so the refusal can still be
 * answered.
 */
export async function bodyOf(
  request: IncomingMessage,
): Promise<string | undefined> {
  let body = "";
  request.setEncoding("utf8");
  request.on("data", (chunk: string) => {
    if (body.length <= BODY_MAX_CHARACTERS) body += chunk;
  });
  await new Promise<void>((resolve, reject) => {
    request.on("end", resolve);
    request.on("error", reject);
  });
  return body.length > BODY_MAX_CHARACTERS ? undefined : body;
}
