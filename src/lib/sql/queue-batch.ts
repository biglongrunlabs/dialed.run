import type { ZodType } from "zod";

/**
 * The loop every queue consumer shares: each message is acked or retried on
 * its own, so one bad message never blocks a batch. A body is a trust boundary
 * and is parsed; an invalid one is acked and reported, because no retry can
 * make it valid. A job that throws is retried by the queue, whose redelivery
 * and DLQ are the retry (law 3).
 */

export interface Reporter {
  captureException: (error: unknown, context: Record<string, string>) => void;
}

export interface ConsumeHandlers<Job> extends Reporter {
  /**
  The job, and its delivery: `attempts` is 1 on the first, and counts up
  on each redelivery of the same message.
  */
  process: (job: Job, delivery: { attempts: number }) => Promise<void>;
  /**
  The sentence reported for a body the schema rejects — each consumer's
  own, so an alert says which queue's producer went wrong.
  */
  invalidMessage: string;
  /**
  Extra context for a job that threw, beside the queue and message id.
  */
  context?: ((job: Job) => Record<string, string>) | undefined;
}

function report(
  reporter: Reporter,
  batch: MessageBatch,
  message: Message,
  error: unknown,
  extra: Record<string, string> = {},
): void {
  reporter.captureException(error, {
    queue: batch.queue,
    messageId: message.id,
    ...extra,
  });
}

/**
 * The loop itself: every message, parsed once. `job` is undefined for a
 * body the schema rejects, and what that means is the caller's policy.
 */
async function eachParsed<Job>(
  batch: MessageBatch,
  schema: ZodType<Job>,
  handle: (message: Message, job: Job | undefined) => Promise<void>,
): Promise<void> {
  for (const message of batch.messages) {
    await handle(message, schema.safeParse(message.body).data);
  }
}

export function consumeEach<Job>(
  batch: MessageBatch,
  schema: ZodType<Job>,
  handlers: ConsumeHandlers<Job>,
): Promise<void> {
  return eachParsed(batch, schema, async (message, job) => {
    if (job === undefined) {
      report(handlers, batch, message, new Error(handlers.invalidMessage));
      message.ack();
      return;
    }
    try {
      await handlers.process(job, { attempts: message.attempts });
      message.ack();
    } catch (error) {
      report(handlers, batch, message, error, handlers.context?.(job));
      message.retry();
    }
  });
}

export interface DeadLetterHandlers<Job> extends Reporter {
  /**
  What to do about a job that exhausted its retries — mark its row, tell
  its user. Nothing for a body that does not parse.
  */
  onJob: (job: Job) => Promise<void>;
  deadLettered: string;
}

/**
 * Law 6: a dead-lettered job lands where a human sees it. Every message is
 * reported and acked, whether or not it parses — the DLQ is the end of the
 * line, and leaving a message there is a silent permanent failure.
 *
 * A handler that throws (D1 away as it marks a row failed) is reported and
 * its message tried again, that one alone (#1812): the dead letters behind
 * it in the delivery are still handled.
 */
export function deadLetterEach<Job>(
  batch: MessageBatch,
  schema: ZodType<Job>,
  handlers: DeadLetterHandlers<Job>,
): Promise<void> {
  return eachParsed(batch, schema, async (message, job) => {
    try {
      if (job !== undefined) await handlers.onJob(job);
    } catch (error) {
      report(handlers, batch, message, error);
      message.retry();
      return;
    }
    report(handlers, batch, message, new Error(handlers.deadLettered));
    message.ack();
  });
}

export interface RedispatchHandlers<TRow, TMessage> extends Reporter {
  queue: { send: (message: TMessage) => Promise<unknown> };
  message: (row: TRow) => TMessage;
  errorContext: (row: TRow) => Record<string, string>;
  describe: (count: number) => string;
}

/**
 * Re-dispatch a batch of rows to a queue, one message each: the producer half
 * of a reconciliation sweep.
 *
 * **The `try` stays inside the loop.** A failed send is reported and skipped,
 * and its row is picked up by the next sweep; outside the loop, one failure
 * would strand every row behind it.
 *
 * The anomaly counts the rows, not the sends that worked: the digest reports
 * that a backlog existed.
 */
export async function redispatchEach<TRow extends { id: string }, TMessage>(
  anomalies: string[],
  rows: readonly TRow[],
  handlers: Readonly<RedispatchHandlers<TRow, TMessage>>,
): Promise<void> {
  if (rows.length === 0) return;

  for (const row of rows) {
    try {
      await handlers.queue.send(handlers.message(row));
    } catch (error) {
      handlers.captureException(error, handlers.errorContext(row));
    }
  }
  anomalies.push(handlers.describe(rows.length));
}
