/**
 * Messages on the dialed-enrichment queue (and its DLQ): a trust boundary,
 * so the consumer parses with this schema, never casts.
 *
 * A job is a **pointer, not the work**: the row, with its URL, is written
 * before the send, so a lost message costs nothing and the hourly sweep
 * re-dispatches anything still `pending`.
 *
 * A wire format between two deploys (law 9): a new job is a new `type`.
 */
import { z } from "zod";

import { rowIdSchema } from "../../lib/ids";
import { LAST_MILLISECOND } from "../../lib/sized";

export const enrichJobSchema = z.object({
  type: z.literal("enrich"),
  productId: rowIdSchema,
  /**
   * When a person asked (epoch ms): a paste or the Desk's Retry. The job
   * reads only a page stored since, and otherwise fetches a fresh one. The
   * sweep's re-sends carry none. Optional, so a message sent before it
   * existed still parses (law 9).
   */
  askedAt: z.number().int().nonnegative().lte(LAST_MILLISECOND).optional(),
});
export type EnrichJob = z.infer<typeof enrichJobSchema>;

/**
 * A pasted link's read (design 318): the pointer is the `link_reads` row,
 * whose URL and `pending` status are written before the send, as the
 * product's are for `enrich`. Added as its own variant (law 9).
 */
export const readLinkJobSchema = z.object({
  type: z.literal("read-link"),
  readId: rowIdSchema,
});
export type ReadLinkJob = z.infer<typeof readLinkJobSchema>;

export const enrichmentMessageSchema = z.discriminatedUnion("type", [
  enrichJobSchema,
  readLinkJobSchema,
]);
export type EnrichmentMessage = z.infer<typeof enrichmentMessageSchema>;
