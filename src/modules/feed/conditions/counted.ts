import { and, eq, isNotNull } from "drizzle-orm";

import { runConditions } from "../../../db/schema-core";

/**
 * The runs a runner's verdicts count for, on their copy in core
 * (`run_conditions`, D-175): a verdict, and a judged feel to band it by. The copy
 * holds weather only once it has settled (D-156), so a run counts a few hours
 * after it ends.
 *
 * One clause for the Call's history, the Call tab's ladder and the profile's
 * coverage, so the three agree.
 */
export function countedConditionsOf(runnerId: string) {
  return and(
    eq(runConditions.userId, runnerId),
    isNotNull(runConditions.verdict),
    isNotNull(runConditions.judgedFeelsLikeC),
  );
}
