import { sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { runConditions } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import type { TempUnit } from "../../../lib/contracts";
import { countedConditionsOf } from "../conditions";
import { bandsAscendingWithGaps, tallyJudged } from "./coverage";
import type { CoverageBand } from "./coverage";

/**
 * Each counted verdict and the feel it was about, for banding: every one
 * the runner has (`countedConditionsOf`), off `run_conditions_user`, in
 * one statement on core. The ladder's read, and the profile's coverage
 * (#1659).
 */
export function countedVerdictsOf(
  database: DrizzleD1Database,
  runnerId: string,
) {
  return database
    .select({
      // Never null: `countedConditionsOf` keeps only rows that hold both.
      judgedFeelsLikeC: sql<number>`${runConditions.judgedFeelsLikeC}`,
      verdict: sql<number>`${runConditions.verdict}`,
    })
    .from(runConditions)
    .where(countedConditionsOf(runnerId));
}

/**
 * The coverage ladder for one runner, gaps included. It counts the runs the
 * Call counts (`countedVerdictsOf`), so the two agree, and a new run joins
 * once its weather settles (D-156), a few hours after it ends.
 */
export async function coverageLadder(
  userId: string,
  unit: TempUnit,
): Promise<CoverageBand[]> {
  const judged = await countedVerdictsOf(coreDb(), userId);
  return bandsAscendingWithGaps(tallyJudged(judged, unit), unit);
}
