/**
 * What `serveApi` runs on in the Worker. Built per request, so the token
 * gate and `last_used_at` share one clock reading; the token gate's
 * remembered refusals are the isolate's, made on first use.
 */
import { env, primaryCoreDb, waitUntil } from "../../env";
import { nowSeconds } from "../../lib/now";
import {
  refusalMemory,
  tokenHolder,
  touchApiToken,
  type RefusalMemory,
} from "../auth/api-tokens";
import { apiSessionGate } from "../auth/api-sessions";
import { captureException, captureReport } from "../ops/sentry";
import { operations } from "./operation-table";
import { isWithinReadLimit, isWithinSessionLimit } from "./rate-limit";
import type { ApiDeps } from "./serve";

const isolate: { refusals?: RefusalMemory } = {};

export function apiDeps(now = nowSeconds()): ApiDeps {
  isolate.refusals ??= refusalMemory();
  const memory = isolate.refusals;
  return {
    operations: operations(),
    report: captureException,
    gate: (headers) =>
      tokenHolder(headers, {
        db: primaryCoreDb(),
        secret: env.API_TOKEN_SECRET,
        now,
        memory,
        keepAlive: waitUntil,
        report: captureReport,
      }),
    withinLimit: (tokenId) => isWithinReadLimit(tokenId),
    withinSessionLimit: (sessionId) => isWithinSessionLimit(sessionId),
    touch: (holder) => touchApiToken(primaryCoreDb(), holder, now),
    keepAlive: waitUntil,
    sessionGate: apiSessionGate,
  };
}
