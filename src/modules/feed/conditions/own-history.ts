import { and, desc, eq, type SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { outfitEntries, runs } from "../../../db/schema-core";

/**
 * A runner's own recent entries, for the screens that reason over their history.
 *
 * **The `ORDER BY` is not decorative.** `LIMIT` without it makes "the 200 rows
 * we looked at" depend on the query plan, so two loads could differ.
 *
 * The cap is there because band maths cannot move into SQL: conditions live in
 * `DIALED_WEATHER`, which `DIALED_CORE` cannot join, so the walk is in code and
 * costs a row each.
 */
export const HISTORY_LIMIT = 200;

export interface OwnEntryRow {
  id: string;
  runId: string;
  verdict: number | null;
  createdAt: number;
  moderationStatus: string;
  /**
   * The run's own columns, joined by its primary key: a lookup a row.
   */
  startedAt: number;
  distanceM: number;
  indoor: boolean;
}

/**
`which` narrows the entries before the cap counts them.
*/
export function recentOwnEntries(
  database: DrizzleD1Database,
  userId: string,
  which?: SQL,
): Promise<OwnEntryRow[]> {
  // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; recentOwnEntries is the one read of a runner's last HISTORY_LIMIT entries; prefill.ts and entries.ts call it rather than copying it
  return database
    .select({
      id: outfitEntries.id,
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; recentOwnEntries is the one read of a runner's last HISTORY_LIMIT entries; prefill.ts and entries.ts call it rather than copying it
      runId: outfitEntries.runId,
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; recentOwnEntries is the one read of a runner's last HISTORY_LIMIT entries; prefill.ts and entries.ts call it rather than copying it
      verdict: outfitEntries.verdict,
      createdAt: outfitEntries.createdAt,
      moderationStatus: outfitEntries.moderationStatus,
      startedAt: runs.startedAt,
      distanceM: runs.distanceM,
      indoor: runs.indoor,
    })
    .from(outfitEntries)
    .innerJoin(runs, eq(runs.id, outfitEntries.runId))
    .where(and(eq(outfitEntries.userId, userId), which))
    .orderBy(desc(outfitEntries.createdAt))
    .limit(HISTORY_LIMIT);
}
