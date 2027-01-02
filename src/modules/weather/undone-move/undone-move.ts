import { and, eq } from "drizzle-orm";

import { runs } from "../../../db/schema-core";
import type { PrimaryCoreDb } from "../../../env";
import { gaveUpClear } from "../../ops/gave-up";
import { isResolved } from "../attach";
import { stillAt, weatherHalfStatements } from "../run-conditions-copy";

/**
 * For the batch that undoes a run's move (#2569): what goes back with a
 * settled status. While the run was `pending` at its new start, the hourly
 * cron may have cleared its copy, or given up on it and listed it. The copy
 * is written again from the readings already saved, so a run settled on
 * fewer hours than it spans waits for no provider. None for a run that was
 * not settled: the cron still has it, or it is still to be listed.
 *
 * Held to the run as the undo leaves it, its times and its settled status,
 * so these miss when the undo does.
 */
export async function settledAgainStatements(
  db: PrimaryCoreDb,
  run: typeof runs.$inferSelect,
) {
  if (!isResolved(run.weatherStatus)) return [];
  const asSettled = eq(runs.weatherStatus, run.weatherStatus);
  const settled = db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.id, run.id), stillAt(run), asSettled));
  return [
    gaveUpClear(db, "weather", settled),
    ...(await weatherHalfStatements(db, run.id, run, asSettled)),
  ];
}
