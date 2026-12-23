/**
 * The API's ceilings on one credential, each a Workers rate-limiting
 * binding asked after its gate, and never by an address. The counts are
 * per Cloudflare location and approximate, which is fine for a ceiling.
 * This is each binding's one reader (`test/bindings-conformance.test.ts`).
 *
 * - `READ_API_LIMITER`: a read token's, 60 requests a minute (design 130
 *   §Cost controls, design 346 gate step 7).
 * - `API_LIMITER`: a session's, 600 a minute, since every photo the app
 *   draws is a request (design 420).
 *
 * A deployment that is not on https has neither, as it has none of auth's
 * limits: the contract job sends thousands of requests on one token and
 * one session, and a 429 to most of them would leave it checking nothing.
 */
import { env } from "../../env";
import { LimitsPosture } from "../ops/limits";

/**
Whether `limiter` allows `key` one more request, where limits are on.
*/
async function doesAllow(
  limiter: RateLimit,
  key: string,
  origin: string | undefined,
): Promise<boolean> {
  if (!LimitsPosture.ofOrigin(origin).isLimited) return true;
  const { success } = await limiter.limit({ key });
  return success;
}

/**
Whether `tokenId` may make one more request this minute.
*/
export async function isWithinReadLimit(
  tokenId: string,
  limiter: RateLimit = env.READ_API_LIMITER,
  origin = env.BETTER_AUTH_URL,
): Promise<boolean> {
  return doesAllow(limiter, tokenId, origin);
}

/**
Whether `sessionId` may make one more request this minute.
*/
export async function isWithinSessionLimit(
  sessionId: string,
  limiter: RateLimit = env.API_LIMITER,
  origin = env.BETTER_AUTH_URL,
): Promise<boolean> {
  return doesAllow(limiter, sessionId, origin);
}
