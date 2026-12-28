/**
 * The `dialed-exports` queue's wire format and consumers. Its own queue
 * (D-86), so a long ZIP build never holds up a run file's parse. Queue
 * bodies are a trust boundary: both consumers parse, never cast.
 */
import { z } from "zod";

import { rowIdSchema } from "../../../lib/ids";
import { consumeEach, deadLetterEach } from "../../../lib/sql/queue-batch";

type Report = (error: unknown, context: Record<string, string>) => void;

export interface ExportConsumers {
  readonly batch: (batch: MessageBatch) => Promise<void>;
  readonly deadLetters: (batch: MessageBatch) => Promise<void>;
}

/**
 * Every job on `dialed-exports`: a pointer to the `data_exports` row, which
 * is the claim and the source of truth. So a duplicate delivery can't finish
 * one export twice, and a lost one is re-sent by the hourly sweep. A new job
 * is a new variant (law 9), never a reshape of this one.
 */
export const exportsQueueMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("account_export"),
    exportId: rowIdSchema,
  }),
]);

export type ExportJob = z.infer<typeof exportsQueueMessageSchema>;

/**
 * What an `account_export` job needs done. `fail` runs from the DLQ, once
 * retries are spent, so the runner is told (law 6).
 */
export interface ExportWork {
  readonly build: (exportId: string) => Promise<void>;
  readonly fail: (exportId: string) => Promise<void>;
}

function jobContext(job: ExportJob): Record<string, string> {
  return { exportId: job.exportId };
}

/**
 * Both consumers over `work`: a job that throws is retried (law 3), a
 * body the schema rejects is acked and reported, and a dead letter marks
 * its export failed (`failExport` tells Sentry the ids) and is reported
 * with the queue and message.
 */
export function exportConsumers(
  work: ExportWork,
  report: Report,
): ExportConsumers {
  return {
    batch: (batch) =>
      consumeEach(batch, exportsQueueMessageSchema, {
        process: (job) => work.build(job.exportId),
        invalidMessage: "invalid exports queue message",
        context: jobContext,
        captureException: report,
      }),
    deadLetters: (batch) =>
      deadLetterEach(batch, exportsQueueMessageSchema, {
        onJob: (job) => work.fail(job.exportId),
        deadLettered: "dead-lettered dialed-exports message",
        captureException: report,
      }),
  };
}
