import { and, eq, lt } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { runs } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { nowSeconds } from "../../../lib/now";

const WEATHER_PENDING_STALE_SECONDS = 24 * 60 * 60;

function secondsAgo(seconds: number): number {
  return nowSeconds() - seconds;
}

/**
 * `failed` is always worth a look: it is terminal. `pending` is only past a
 * day, by `started_at`, since `runs` keeps no time it entered the system. So
 * a file uploaded a day or more after its run counts at once, while the
 * retry cron, which reads the import's time, may still be trying it.
 *
 * The daily digest runs it (`dispatch`).
 */
export async function checkWeatherBacklog(anomalies: string[]): Promise<void> {
  const db = coreDb();
  const staleBefore = secondsAgo(WEATHER_PENDING_STALE_SECONDS);
  const stuckPending = and(
    eq(runs.weatherStatus, "pending"),
    lt(runs.startedAt, staleBefore),
  );
  // Two reads joined, not one `OR`: each state has a partial index, and
  // SQLite walks every run to answer both at once (#1338).
  const idsOf = (state: SQL | undefined) =>
    db.select({ id: runs.id }).from(runs).where(state);
  const stuck = await idsOf(eq(runs.weatherStatus, "failed")).unionAll(
    idsOf(stuckPending),
  );
  if (stuck.length > 0) {
    anomalies.push(
      `weather backlog: ${String(stuck.length)} run(s) failed/stuck pending`,
    );
  }
}
