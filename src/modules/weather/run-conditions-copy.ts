/**
 * Weather's half of `run_conditions` (D-175, design 189): the copy of a
 * run's conditions the consensus reads in core, written in the same batch
 * that settles the run, so the run's status and the copy are one fact.
 *
 * Feed writes the other half (the entry's verdict, time and audience);
 * each half is written only by the module that owns the fact it copies.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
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
The start and length of a run that an attach fetched hours for.
*/
export type SampledTimes = Readonly<{ startedAt: number; durationS: number }>;

/**
 * Whether the run is still at the times its hours were fetched for, read
 * when the status write runs (design 278). A retime while the provider
 * answered sets the run back to `pending` for its new hours, and the
 * attempt that fetched the old ones must not settle it over that: its
 * write misses. When the move stands, the hourly cron settles the run for
 * the hours it now has. When it is undone, `retimeRun` puts the run back as
 * it was, a settled one with its copy (#2569).
 * Nothing to hold to when nothing was fetched.
 */
export function stillAt(sampled: SampledTimes | undefined): SQL | undefined {
  return sampled === undefined
    ? undefined
    : and(
        eq(runs.startedAt, sampled.startedAt),
        eq(runs.durationS, sampled.durationS),
      );
}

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
 *
 * With `sampled`, the copy is of those hours, and lands only while the run
 * is still at them (#2489), as the status write beside it does: a run
 * retimed since may have its new hours' copy already. With `onlyIf`, only
 * while that holds of the run too.
 */
export async function weatherHalfStatements(
  db: CoreDb,
  runId: string,
  sampled?: SampledTimes,
  onlyIf?: SQL,
) {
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
  const { startedAt, durationS } = sampled ?? run;
  const derived = await conditionsForRuns([{ ...run, startedAt, durationS }]);
  const conditions = derived.get(run.id);
  const half =
    conditions === undefined ? NO_WEATHER : weatherHalfOf(conditions);
  const stillTheRun = and(eq(runs.id, run.id), stillAt(sampled), onlyIf);
  return [
    // batch-unguarded -- a run deleted or retimed since the read has no copy to
    // write here, and the status write beside it misses for the same reason
    db
      .insert(runConditions)
      .select(
        rowWhere(
          runConditions,
          { runId: run.id, userId: run.userId, ...half },
          sql`exists (select 1 from ${runs} where ${stillTheRun})`,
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
