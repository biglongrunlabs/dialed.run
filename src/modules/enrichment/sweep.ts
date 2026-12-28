/**
 * The enrichment sweep (design 258 proposal 5): the hourly re-drive of
 * products enrichment has not finished, and the two digest checks on what
 * it finished and what it gave up on. `dispatch` decides when each runs
 * and hands in the queue and the reporter; what each does is this
 * module's, since it is the one that writes a product's extraction
 * columns.
 */
import { and, desc, eq, inArray, lt, sql, type SQL } from "drizzle-orm";

import { products } from "../../db/schema-core";
import { coreDb, primaryCoreDb } from "../../env";
import { chunked, IN_LIST_CHUNK } from "../../lib/chunked";
import { nowSeconds } from "../../lib/now";
import { columnWhere, stalledPending } from "../../lib/sql/keyed-read";
import { redispatchEach } from "../../lib/sql/queue-batch";
import {
  abandonedBefore,
  extractionDone,
  extractionFailed,
  extractionPending,
  sweepOwed,
} from "./abandon";
import { redispatchStalledReads } from "./link-reads/sweep";
import type { EnrichJob } from "./queue-messages";
import type { RequestDeps } from "./request";

/**
 * Reconciliation for the enrichment path (law 8c): `extraction_status =
 * 'pending'` is the durable "owes an extraction" marker, and this re-drives
 * it, so `requestEnrichment` may lose a queue send without losing the work.
 *
 * The grace is measured from `created_at`, not from when the row went
 * pending, so a product re-requested later is "stalled" on the next
 * firing. That costs a duplicate message, not a duplicate fetch.
 */
const ENRICHMENT_STALL_GRACE_S = 15 * 60;

/**
 * `failed` products past the grace window and still owed a retry
 * (`sweepOwed`: inside the first day and under the try cap).
 *
 * `failed` cannot say whether the page has nothing or the model was down
 * for twenty minutes, so both are re-driven: a page with nothing costs a
 * few more tries, where a product wrongly abandoned stays without its
 * composition. Bounded, because each try at a page that refuses us may be
 * a proxy credit. Past the day the row is *abandoned*: the daily digest
 * counts it, the Desk's Gave up lists it (law 6), and a fresh paste of the
 * URL claims it again.
 *
 * **The re-drive is a claim, not just a send** (law 2): the consumer
 * ignores anything but `pending`, so the row is flipped before the send,
 * and a send that fails leaves it for the next sweep.
 */
function failedAndOwed(): SQL | undefined {
  const staleBefore = nowSeconds() - ENRICHMENT_STALL_GRACE_S;
  return and(
    extractionFailed(),
    lt(products.createdAt, staleBefore),
    sweepOwed(),
  );
}

/**
The hourly re-drive: stalled `pending` products, and `failed` ones still owed a try.
*/
export async function redispatchStalledEnrichments(
  anomalies: string[],
  queue: RequestDeps["queue"],
  report: RequestDeps["captureException"],
): Promise<void> {
  // Two reads rather than one with an OR. The `pending` half is exactly
  // the question `stalledPending` already asks, and the `failed` half has
  // a bound it does not — so each is asked of the helper that fits, and
  // the failed half goes unlimited, since a day's failed pastes is small
  // where a stuck-pending backlog is not.
  const db = coreDb();
  // A link's reads, on the same hour (design 318).
  await redispatchStalledReads(primaryCoreDb(), anomalies, {
    queue,
    captureException: report,
  });
  const pending = await stalledPending(
    db,
    {
      table: products,
      id: products.id,
      pending: extractionPending(),
      createdAt: products.createdAt,
      // Drawn at random, so past a hundred waiting each firing takes a
      // random hundred, and a product may wait more than one firing.
      order: sql`random()`,
    },
    ENRICHMENT_STALL_GRACE_S,
  );
  const failedIds = await columnWhere(
    db,
    products,
    products.id,
    failedAndOwed(),
  );
  // The claim (law 2), before the send: the consumer treats only `pending`
  // as work. Re-checked against the status rather than trusting the read,
  // so a row that finished in between is not un-finished.
  //
  // In chunks: a day's failures have no cap, and D1 refuses more than 100
  // parameters in one statement — which would fail the whole claim, and
  // with it the re-dispatch. Each row's claim stands alone (it re-checks
  // its own status), so the chunks need not land together.
  await Promise.all(
    chunked(failedIds, IN_LIST_CHUNK).map((chunk) =>
      db
        .update(products)
        .set({ extractionStatus: "pending" })
        .where(
          and(
            inArray(products.id, chunk),
            eq(products.extractionStatus, "failed"),
          ),
        ),
    ),
  );
  const stalled = [...pending, ...failedIds.map((id) => ({ id }))];
  // fallow-ignore-next-line code-duplication -- the third caller of redispatchEach, beside imports and revocations: the loop is extracted, and what rhymes is the call, which names a different table, queue and sentence
  await redispatchEach(anomalies, stalled, {
    queue,
    captureException: report,
    message: (row): EnrichJob => ({ type: "enrich", productId: row.id }),
    errorContext: (row) => ({
      surface: "enrichment-redispatch",
      productId: row.id,
    }),
    describe: (count) =>
      `${String(count)} product(s) unfinished by enrichment and were re-dispatched`,
  });
}

/**
 * The share, in percent, of recently enriched products with no composition
 * at which the digest speaks. An empty one is no *error*, so nothing else
 * reports it: the page may state none, the prompt budget may have cut the
 * answer off, or the model may have missed it. A jump means something
 * changed: a budget that stopped reaching the spec, a worse model, a
 * platform that moved its markup.
 *
 * Read over **the most recent 1000** by `created_at`: without the order the
 * oldest come back and the share stops moving. `products_extraction_done`
 * serves the order, so the read stops after about 1000 index entries.
 *
 * Half is a **deliberately loose** bound, not a tuned one: the eval corpus
 * would give about one page in twenty-two, and a line that appears every
 * day gets ignored. Tighten it once production has a baseline.
 */
const EMPTY_COMPOSITION_ALERT = 50;

export async function checkExtractionYield(anomalies: string[]): Promise<void> {
  const db = coreDb();
  const done = await db
    .select({ composition: products.fabricComposition })
    .from(products)
    .where(extractionDone())
    .orderBy(desc(products.createdAt))
    .limit(1000);
  if (done.length === 0) return;

  const empty = done.filter((row) => row.composition === null).length;
  const share = Math.round((empty / done.length) * 100);
  if (share < EMPTY_COMPOSITION_ALERT) return;
  anomalies.push(
    `${String(empty)} of ${String(done.length)} enriched product(s) have no composition (${String(share)}%)`,
  );
}

/**
 * The digest's count of products enrichment gave up on: `failed`, and past
 * the day the hourly sweep spends on them (law 6). The Desk's Gave up lists
 * each one (`listAbandonedEnrichments`).
 */
export async function checkAbandonedEnrichments(
  anomalies: string[],
): Promise<void> {
  const failedPastTheWindow = and(
    extractionFailed(),
    lt(products.createdAt, abandonedBefore()),
  );
  const abandoned = await columnWhere(
    coreDb(),
    products,
    products.id,
    failedPastTheWindow,
  );
  if (abandoned.length === 0) return;
  anomalies.push(
    `${String(abandoned.length)} product(s) abandoned by enrichment: failed, and past the sweep's day of retries`,
  );
}
