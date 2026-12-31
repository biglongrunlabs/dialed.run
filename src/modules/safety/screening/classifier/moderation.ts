/**
 * The moderation classifier's wire format and its threshold rule.
 *
 * **Nothing here reads a binding**, so `npm run eval:photos` and the Worker
 * run the same code, and a threshold is measured against the implementation
 * that enforces it. The key is an argument for the same reason:
 * `./from-env.ts` reads it from `env`, the eval from `.dev.vars`.
 */
import { z } from "zod";

import { readCappedText } from "../../../../lib/read-capped";
import { listUpTo } from "../../../../lib/sized";

/**
 * Only the categories that accept image input. The model's others are
 * **text-only**: an image scores 0 on them by construction, and reporting
 * those zeros would imply a coverage this does not have.
 *
 * **`sexual/minors` is one of them**, so images of minors are not covered by
 * this model at all. That is Cloudflare's CSAM scanning tool, configured in
 * the dashboard, a complement and not an alternative. Never describe
 * anything in this module as covering it.
 */
export const imageCategories = [
  "sexual",
  "violence",
  "violence/graphic",
  "self-harm",
  "self-harm/intent",
  "self-harm/instructions",
] as const;

export type ImageCategory = (typeof imageCategories)[number];
export type CategoryScores = Record<ImageCategory, number>;

/**
 * The most a score is read as. The model's scores run from 0 to 1, and
 * this is far past that on purpose: a score over 1 is over every
 * threshold, so the photo is held for a person, where a refused answer
 * would leave it waiting on a read that fails the same way next time.
 */
export const SCORE_MAX = 1000;

const scoreSchema = z.number().gte(0).lte(SCORE_MAX);

const categoryScoresSchema = z.record(z.enum(imageCategories), scoreSchema);

/**
 * The most the answer may weigh. One image's answer is under two
 * kilobytes; past this it is not one, and is read no further.
 */
export const ANSWER_MAX_BYTES = 65_536;

/**
The most results read. One image is sent, so one result answers it.
*/
export const RESULTS_MAX = 16;

export const MODERATION_MODEL = "omni-moderation-latest";

/**
 * Per-category thresholds are config, not source (`../thresholds`): a
 * photo scoring at or over its category's is held. Per-category rather
 * than one number, because the model's own `flagged` boolean bundles
 * categories whose base rates on running photos are nothing alike, and
 * its documented failure mode is over-sensitivity, with revealing swimwear
 * and underwear inside `sexual`, which is ordinary running kit.
 */

/**
 * The floor of the middle band: high enough to be worth a person's eye, too
 * low to hide a runner's photo over. Between the floor and the hold score
 * the photo *stays visible* and a reviewer looks at it anyway, which gives a
 * calibration signal from real photos that `npm run eval:photos` cannot.
 *
 * Half of each category's hold score, derived rather than configured so a
 * floor can never sit above its own threshold, which would leave the middle
 * band empty.
 */
export function reviewFloorsOf(holds: CategoryScores): CategoryScores {
  return {
    sexual: holds.sexual / 2,
    violence: holds.violence / 2,
    "violence/graphic": holds["violence/graphic"] / 2,
    "self-harm": holds["self-harm"] / 2,
    "self-harm/intent": holds["self-harm/intent"] / 2,
    "self-harm/instructions": holds["self-harm/instructions"] / 2,
  };
}

/**
 * The answer, as far as the decision reads it. Built where it is parsed,
 * so none of it runs when the module loads.
 */
function moderationResponseSchema() {
  const score = scoreSchema.optional();
  // The image categories only, each optional here and required by
  // `scoresFrom`, which names any that are missing. Every other key the
  // answer scores is ignored, unread.
  const scores = z.object({
    sexual: score,
    violence: score,
    "violence/graphic": score,
    "self-harm": score,
    "self-harm/intent": score,
    "self-harm/instructions": score,
  } satisfies Record<ImageCategory, z.ZodType>);
  const result = z.object({ flagged: z.boolean(), category_scores: scores });
  // No `.min(1)`: `classifyImage` refuses an empty list, and has to, since
  // `.min(1)` narrows nothing at the type level.
  return z.object({ results: listUpTo(result, RESULTS_MAX) });
}

export interface ModerationResult {
  /**
  The model's own boolean. Never acted on or stored; only the eval reports it.
  */
  flagged: boolean;
  scores: CategoryScores;
}

/**
 * What the scores come to: `flag` hides the photo, `review` leaves it up and
 * asks a person, `pass` publishes it.
 *
 * **Not `result.flagged`.** That boolean is the model's own policy, tuned
 * for a general-purpose chat product; the scores are what we tune.
 */
export type ScreenDecision = "pass" | "review" | "flag";

export function decide(
  scores: CategoryScores,
  holds: CategoryScores,
): ScreenDecision {
  const isCrossed = imageCategories.some(
    (category) => scores[category] >= holds[category],
  );
  if (isCrossed) return "flag";
  // The middle band. Checked only after the block test, so a score over
  // its threshold is never merely "reviewed" — `flag` is the stronger
  // answer and wins wherever both are true.
  const floors = reviewFloorsOf(holds);
  const isBorderline = imageCategories.some(
    (category) => scores[category] >= floors[category],
  );
  return isBorderline ? "review" : "pass";
}

/**
 * Classifies one image. Throws on a non-2xx or an unparseable body; the
 * caller decides what a failure means (law 5 — here it means the photo
 * stays `pending`, so its owner sees it and nobody else does).
 *
 * The image goes as a base64 data URL rather than a link: a photo being
 * screened is an R2 object behind an authenticated route, and only one
 * that has passed is copied to the public bucket. Our upload cap is 10 MB
 * and theirs is 20 MB, so base64's ~33% inflation still fits.
 */
export async function classifyImage(params: {
  bytes: Uint8Array;
  contentType: string;
  apiKey: string;
  fetchImpl: typeof fetch;
}): Promise<ModerationResult> {
  const { fetchImpl } = params;
  const response = await fetchImpl("https://api.openai.com/v1/moderations", {
    method: "POST",
    headers: {
      authorization: `Bearer ${params.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODERATION_MODEL,
      input: [
        {
          type: "image_url",
          image_url: {
            url: `data:${params.contentType};base64,${base64Of(params.bytes)}`,
          },
        },
      ],
    }),
    // Law 4: every outbound fetch gets a timeout and a zod parse. A slow
    // upstream must never wedge a request or a cron sweep.
    signal: AbortSignal.timeout(10_000),
  });

  const parsed = moderationResponseSchema().parse(
    await moderationAnswer(response, ANSWER_MAX_BYTES),
  );
  const [result] = parsed.results;
  if (!result) throw new ModerationError("moderation returned no results");

  return {
    flagged: result.flagged,
    scores: scoresFrom(result.category_scores),
  };
}

export class ModerationError extends Error {}

/**
 * An answer shaped as this repo no longer reads it: a category the
 * provider stopped scoring. An outage passes on its own and this does
 * not, so it is the one refusal screening reports (law 6).
 */
export class ModerationShapeError extends ModerationError {}

/**
 * What the moderation endpoint answered, as JSON still to be parsed. An
 * error status is refused by its number, and the body is read no further
 * than `limit` bytes: each caller knows how much its own answer weighs.
 */
export async function moderationAnswer(
  response: Response,
  limit: number,
): Promise<unknown> {
  if (!response.ok) {
    throw new ModerationError(`moderation ${String(response.status)}`);
  }
  const answer = await readCappedText(
    response,
    limit,
    (detail) => new ModerationError(`moderation answer ${detail}`),
  );
  return JSON.parse(answer);
}

/**
 * The image-capable categories, each as the answer scored it.
 *
 * An answer that leaves any of them out is refused, and the photo stays
 * pending for the next sweep: a category nobody scored is not a score. A
 * provider that changed its shape holds new photos as an outage does, but
 * unlike an outage it is reported, on every photo it holds
 * (`ModerationShapeError`). It names only the missing categories, never
 * the answer (law 7).
 */
function scoresFrom(
  raw: Readonly<Partial<Record<ImageCategory, number | undefined>>>,
): CategoryScores {
  const missing = imageCategories.filter(
    (category) => raw[category] === undefined,
  );
  if (missing.length > 0) {
    throw new ModerationShapeError(
      `moderation answer lacks: ${missing.join(", ")}`,
    );
  }
  const entries = imageCategories.map(
    (category) => [category, raw[category]] as const,
  );
  return categoryScoresSchema.parse(Object.fromEntries(entries));
}

/**
 * Base64 without Node's Buffer, because this runs in workerd too.
 *
 * Chunked: spreading a multi-megabyte array into one `String.fromCodePoint`
 * call overflows the stack, and our cap is 10 MB.
 */
function base64Of(bytes: Uint8Array): string {
  const CHUNK = 0x80_00;
  // A chunk count rather than a `<` on the byte length: `<` and `<=` there
  // give the same string, so no test could tell them apart.
  const chunks = Array.from(
    { length: Math.ceil(bytes.length / CHUNK) },
    (_, index) =>
      String.fromCodePoint(
        ...bytes.subarray(index * CHUNK, (index + 1) * CHUNK),
      ),
  );
  return btoa(chunks.join(""));
}
