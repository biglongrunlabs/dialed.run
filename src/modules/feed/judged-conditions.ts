import type { Conditions } from "./conditions";

/**
 * The temperature a run is judged at, not always the one it started at: a run
 * can begin at 4° and finish at 12°, and its verdict covers all of it (R-5).
 * So a run is judged at its worst hour for its verdict.
 *
 * - Felt cold (`verdict < 0`): the coldest hour, the one the outfit failed in.
 * - Felt warm (`verdict > 0`): the warmest, for the same reason.
 * - Dialed, or not rated: the starting hour, the one they dressed for.
 *
 * The sign convention is `verdictScale`'s, pinned by
 * `judged-conditions.test.ts`.
 */
export function judgedFeelsLikeC(
  conditions: Conditions,
  verdict: number | null,
): number {
  // Equivalent mutant: `null` fails both comparisons below and reaches the
  // same return. It stays because "no verdict yet" and "the outfit was
  // right" are different facts that share a value. The two comparisons are
  // not equivalent, and carry no directive.
  // Stryker disable next-line ConditionalExpression
  if (verdict === null) return conditions.feelsLikeC;
  if (verdict < 0) return conditions.span.minFeelsLikeC;
  if (verdict > 0) return conditions.span.maxFeelsLikeC;
  return conditions.feelsLikeC;
}
