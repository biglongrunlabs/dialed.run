/**
 * The production classifier, assembled from the environment. A thin seam:
 * everything with behaviour in it (`./moderation`) takes the key as an
 * argument, so the eval on a laptop and the Worker run the same code.
 *
 * **An absent key returns `undefined`, a supported state** (law 5): photos
 * stay `pending`, seen by their owners and nobody else, and the
 * `screening-retry` cron works through them, a batch a firing, once the key
 * exists.
 */
import { env } from "../../../../env";
import { outboundFetch } from "../../../../lib/outbound";
import { spendReceipt } from "../../../ops/limits";
import type { Classify } from "../screening";

import { classifyImage } from "./moderation";

export function classifierFromEnv(): Classify | undefined {
  const apiKey: unknown = env.OPENAI_API_KEY;
  return typeof apiKey !== "string" || apiKey === ""
    ? undefined
    : (receipt, params) => {
        spendReceipt(receipt, "photo-runner");
        return classifyImage({
          ...params,
          apiKey,
          fetchImpl: outboundFetch(env, "photo-screen"),
        });
      };
}
