/**
 * Weather's half of `run_conditions` (D-175, design 189): the copy of a
 * run's conditions the consensus reads in core, written in the same batch
 * that settles the run, so the run's status and the copy are one fact.
 *
 * Feed writes the other half (the entry's verdict, time and audience);
 * each half is written only by the module that owns the fact it copies.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { runConditions, runs } from "../../db/schema-core";
import { weatherHalfOf } from "../../lib/contracts";
import { inJsonList } from "../../lib/sql/json-list";
import { rowWhere } from "../../lib/sql/row-where";
import { conditionsForRuns } from "./run-conditions";

type CoreDb = DrizzleD1Database<Record<string, unknown>>;

// SQL NULL, the value a column with no conditions holds: `undefined`
// would leave the old half in place on an upsert's update.
const NO_WEATHER = {
  feelsLikeC: sql`NULL`,
  minFeelsLikeC: sql`NULL`,
  maxFeelsLikeC: sql`NULL`,
  precipClass: sql`NULL`,
  source: sql`NULL`,
};

/**
 * The statement that writes a run's weather half, or clears it when the
 * run has no conditions to copy. An upsert on the run id, touching only
 * this half, so it is the same row whether feed wrote first or not, and
 * writing it twice is writing it once (law 1). A read, then a statement
 * for the caller's batch: a batch cannot branch on its own reads.
 *
 * In a list, never bare: a drizzle builder is thenable, so an async
 * function returning one would run it when its promise resolved, and hand
 * back the result instead of the statement. The list is empty when the
 * run is gone, and the statement writes nothing when it has gone since.
 */
export async function weatherHalfStatements(db: CoreDb, runId: string) {
  const [run] = await db
    .select({
      id: runs.id,
      userId: runs.userId,
      lat: runs.lat,
      lng: runs.lng,
      startedAt: runs.startedAt,
      durationS: runs.durationS,
    })
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);
  if (run === undefined) return [];
  const derived = await conditionsForRuns([run]);
  const conditions = derived.get(run.id);
  const half =
    conditions === undefined ? NO_WEATHER : weatherHalfOf(conditions);
  return [
    // batch-unguarded -- a run deleted since the read has no copy to write, and
    // the status write beside it finds no run either
    db
      .insert(runConditions)
      .select(
        rowWhere(
          runConditions,
          { runId: run.id, userId: run.userId, ...half },
          sql`exists (select 1 from ${runs} where ${eq(runs.id, run.id)})`,
        ),
      )
      .onConflictDoUpdate({ target: runConditions.runId, set: half }),
  ];
}

/**
 * Clears the weather half of runs whose conditions are owed again
 * (`pending`): the hourly retry cron's repair (law 8c, reconciliation).
 * A run is set back to `pending` by a retime, a refetch or the Desk's
 * Retry, and settling it again writes a fresh half; until then the old
 * one must not count.
 *
 * Asked again as the clear runs, not taken from the caller's read: a run
 * attached since then has a fresh half, and nothing would write it again,
 * because the cron reads only `pending` runs (#1342).
 */
export function clearWeatherHalves(db: CoreDb, runIds: readonly string[]) {
  const stillPending = db
    .select({ id: runs.id })
    .from(runs)
    .where(and(inJsonList(runs.id, runIds), eq(runs.weatherStatus, "pending")));
  return db
    .update(runConditions)
    .set(NO_WEATHER)
    .where(inArray(runConditions.runId, stillPending));
}
