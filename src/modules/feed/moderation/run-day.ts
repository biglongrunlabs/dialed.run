/**
 * The day a run was, as the removal email names it: "Sat, Aug 29". Formatted
 * when the email is owed, so the sender needs no database.
 *
 * In the run's own zone (`runZoneOf`, R-96). The observation lives in
 * `dialed-weather`, which D1 cannot join to `dialed-core`, so it is a second
 * read. With no observation it is the runner's saved zone, never the zone of
 * the device the moderator removed it from.
 *
 * **Degrade, don't fail** (law 5): a weather read that fails is reported, and
 * the day falls back to the runner's zone.
 */
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { runs } from "../../../db/schema-core";
import { proseDayLabel, runZoneOf } from "../../../lib/dates";
import { firstRowWhere } from "../../../lib/sql/keyed-read";

import { homeZoneOnly } from "../../notifications";
import { type Conditions, observationsForRuns } from "../conditions";
import type { Report } from "../entries";

type Run = Parameters<typeof observationsForRuns>[0][number];

/**
 * The run's day, or nothing for a missing run, whose email says "one of your
 * runs".
 */
export async function runDayOf(
  db: DrizzleD1Database,
  runId: string,
  report: Report,
): Promise<string | undefined> {
  // A primary-key read; `observationsForRuns` takes the run row as it is.
  const run = await firstRowWhere(db, runs, eq(runs.id, runId));
  if (run === undefined) return undefined;
  const [observed, runner] = await Promise.all([
    observedConditionsOf(run, report),
    homeZoneOnly(db, run.userId),
  ]);
  return proseDayLabel(
    run.startedAt,
    runZoneOf(observed?.timeZone, runner.homeZone),
  );
}

async function observedConditionsOf(
  run: Run,
  report: Report,
): Promise<Conditions | undefined> {
  try {
    const conditions = await observationsForRuns([run]);
    return conditions.get(run.id);
  } catch (error) {
    report(error, { surface: "removal-run-day", runId: run.id });
    return undefined;
  }
}
