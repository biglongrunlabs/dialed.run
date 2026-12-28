import { eq } from "drizzle-orm";

import { imports } from "../../../db/schema-core";
import { stalledPending } from "../../../lib/sql/keyed-read";
import { redispatchEach, type Reporter } from "../../../lib/sql/queue-batch";
import { coreDb } from "../core-db";
import { importJob } from "../queue-messages";
import type { ImportsQueueProducer } from "./imports";

/**
 * How old a `pending` import must be before it is sent again, so this never
 * races a dispatch still in flight.
 *
 * `startImport` writes to R2, the row, then the queue, and nothing spans them
 * (law 8c): a send that fails leaves a row `pending` with nothing to pick it
 * up. Sending again is safe because the consumer claims the row before
 * working, and each message is its own claimant (`importJob`): a second one
 * finds the row claimed or concluded, and stops.
 */
const IMPORT_STALL_GRACE_S = 15 * 60;

/**
The daily digest's re-drive of stalled imports.
*/
export async function redispatchStalledImports(
  anomalies: string[],
  queue: ImportsQueueProducer,
  report: Reporter["captureException"],
): Promise<void> {
  const stalled = await stalledPending(
    coreDb(),
    {
      table: imports,
      id: imports.id,
      pending: eq(imports.status, "pending"),
      createdAt: imports.createdAt,
      order: imports.createdAt,
    },
    IMPORT_STALL_GRACE_S,
  );
  await redispatchEach(anomalies, stalled, {
    queue,
    captureException: report,
    message: (row) => importJob(row.id),
    errorContext: (row) => ({
      surface: "import-redispatch",
      importId: row.id,
    }),
    describe: (count) =>
      `${String(count)} import(s) stalled pending and were re-dispatched`,
  });
}
