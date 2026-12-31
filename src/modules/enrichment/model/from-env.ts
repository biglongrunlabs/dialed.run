import type { CountedExtractionModel } from "./counted";
import { env } from "../../../env";
import { outboundFetch } from "../../../lib/outbound";
import {
  createChatCompletionsModel,
  OPENAI_ENDPOINT,
} from "./chat-completions";

/**
 * The production model, as the owner's eval decided it (D-32), in OpenAI's
 * own id: no `openai/` prefix, which is OpenRouter's. A constant rather
 * than a binding, because it is a choice with accuracy and cost behind it
 * and belongs where a diff shows it.
 *
 * With no `OPENAI_API_KEY` there is no model, which is a supported state:
 * the ladder stops at the declared rungs and the product has no
 * composition (law 5).
 */
const MODEL = "gpt-6-luna";

/**
 * Its reasoning effort: `none`. Design 318's eval (`eval/results-318.md`)
 * scored it a point under the default on these pages at half the latency,
 * and F's read is now something a runner watches fill.
 */
const REASONING_EFFORT = "none";

/**
 * The model for a key handed in rather than read: a test cannot change the
 * Worker's bindings from inside the isolate, so only a parameter makes
 * both "no key, no model" and "a key builds one" testable.
 */
export function extractionModelFor(
  apiKey: string | undefined,
  fetchImpl: typeof fetch,
): CountedExtractionModel | undefined {
  // An unset secret arrives as an empty string as often as undefined.
  if (apiKey === undefined || apiKey === "") return undefined;
  return createChatCompletionsModel(apiKey, {
    endpoint: OPENAI_ENDPOINT,
    model: MODEL,
    reasoningEffort: REASONING_EFFORT,
    fetchImpl,
  });
}

export function extractionModelFromEnv(): CountedExtractionModel | undefined {
  return extractionModelFor(
    env.OPENAI_API_KEY,
    outboundFetch(env, "extraction-model"),
  );
}
