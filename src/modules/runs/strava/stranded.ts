import { stravaRevocations } from "../../../db/schema-core";
import { redispatchEach, type Reporter } from "../../../lib/sql/queue-batch";
import { coreDb } from "../core-db";
import type { RevokeJob } from "../queue-messages";
import type { RevokeQueueProducer } from "./oauth";

/**
 * Re-dispatches revocations still owed, up to 100 a run. A disconnect writes
 * its `strava_revocations` row with the delete and then sends a queue message
 * as a fast path; if that is lost, only this finds the row. The daily digest
 * runs it. Re-dispatched, not revoked inline: the consumer owns that path.
 */
export async function redispatchStrandedRevocations(
  anomalies: string[],
  queue: RevokeQueueProducer,
  report: Reporter["captureException"],
): Promise<void> {
  const db = coreDb();
  const stranded = await db
    .select({ id: stravaRevocations.id })
    .from(stravaRevocations)
    .limit(100);
  await redispatchEach(anomalies, stranded, {
    queue,
    captureException: report,
    message: (row): RevokeJob => ({
      type: "strava_revoke",
      revocationId: row.id,
    }),
    errorContext: (row) => ({
      surface: "revocation-redispatch",
      revocationId: row.id,
    }),
    describe: (count) =>
      `${String(count)} Strava revocation(s) awaited re-dispatch`,
  });
}
