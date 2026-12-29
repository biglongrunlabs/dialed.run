import {
  and,
  desc,
  eq,
  exists,
  gt,
  gte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import {
  dlqBatchHandler,
  gaveUpClear,
  gaveUpUpsert,
  shortRawError,
} from "../ops/gave-up";
import { productLinks, products, productSnapshots } from "../../db/schema-core";
import type { PrimaryCoreDb } from "../../env";
import { nowSeconds } from "../../lib/now";
import { firstRowWhere } from "../../lib/sql/keyed-read";
import { consumeEach } from "../../lib/sql/queue-batch";
import type { ExtractedProduct } from "../../lib/contracts";
import { applyExtraction, type ApplyReport } from "../products";
import {
  dropProductLink,
  recordLinkRead,
  type ProductRef,
} from "../products/links";
import {
  mapPageCodes,
  pageAgreement,
  takeBrandName,
  type PageCheck,
} from "../products/matching";
import { abandonedBefore } from "./abandon";
import {
  beforeStored,
  PageFetchError,
  pageFailureReason,
  ProxyBusyError,
} from "./bounds";
import { rereadIfOwed } from "./enqueue";
import { fetchProductPage } from "./fetch-page";
import { isHomeLanding } from "./home-landing";
import { runLadder, type LadderResult } from "./ladder";
import { UnreadableAnswerError } from "./model/chat-completions";
import { isTerminalFailure, rungAfterModel } from "./model-turn";
import { markReadFailed, processReadJob } from "./link-reads";
import {
  enrichmentMessageSchema,
  type EnrichJob,
  type EnrichmentMessage,
} from "./queue-messages";
import { putSnapshot, readSnapshot, recordSnapshot } from "./snapshot";
import type { EnrichmentDeps } from "./deps";
import { Uncounted, type ReceiptFor } from "../ops/limits";
import type { ModelTurn } from "./model/counted";
import {
  claimModelTurn,
  claimPageFetch,
  claimProxyFor,
  forgetProductProxyCall,
} from "./spend-limit";

type Db = DrizzleD1Database & { $client: D1Database };

/**
 * The `dialed-enrichment` consumer: fetch → snapshot → ladder → write-back,
 * once per product, and safely more than once.
 *
 * **A redelivery must not fetch again**: a fetch has a bill and a blocklist
 * behind it. So a snapshot fetched inside `REUSE_WINDOW_MS`, or one whose
 * `rung` is still `none` at any age, is read instead, if it was stored after
 * the link was added (`fetchedSinceAdded`).
 *
 * **A person's ask is the exception.** A paste or the Desk's Retry sends
 * `askedAt`, and that job reuses only a page stored since.
 *
 * **Only a `pending` row is work**: `requestEnrichment` flips the row before
 * sending, so `pending` is the claim. Any other message is acked with
 * nothing read, but a `done` product whose `source_url` it has never read is
 * asked for once more (`rereadIfOwed`), for a delivery that ended before
 * asking.
 *
 * **Which errors are terminal is the one judgement here.** A
 * `PageFetchError` (a refusing page, or what `beforeStored` makes one while
 * the page is fetched and stored) and an `UnreadableAnswerError` are one
 * failed try: the row goes to `failed` and the message is acked (law 6), and
 * the hourly sweep re-drives it while `sweepOwed` says so. Anything else,
 * such as a failed proxy count (`CountFailedError`), a D1 error before the
 * fetch, a write-back conflict or a model HTTP error, is thrown for the
 * queue's retries (law 3), and the DLQ handler below marks the row.
 */

const REUSE_WINDOW_MS = 60 * 60 * 1000;

/**
 * A failure the queue does not retry (`isTerminalFailure`): the row goes to
 * `failed`, with one try counted.
 *
 * **Listed only once the system stops retrying** (R-119). Inside the
 * product's first day the failure is parked on it (`extraction_error`,
 * `extraction_tries`), and `listAbandonedEnrichments` lists it when the day
 * runs out. Past the day the sweep does not retry it, so it is listed now, in
 * the batch that fails it.
 */
async function markFailed(
  db: Db,
  product: { id: string; createdAt: number },
  error: PageFetchError | UnreadableAnswerError,
): Promise<void> {
  const failed = stillPending(product.id);
  if (product.createdAt > abandonedBefore()) {
    await db
      .update(products)
      .set({
        extractionStatus: "failed",
        extractionError: shortRawError(error.message),
        extractionTries: sql`coalesce(${products.extractionTries}, 0) + 1`,
      })
      .where(failed);
    return;
  }
  // The row first, so its condition reads the product before the update
  // fails it.
  await db.batch([
    gaveUpUpsert(
      db,
      {
        kind: "enrichment",
        subjectId: product.id,
        reason: pageFailureReason(error.message),
        rawError: error.message,
        tries: 1,
      },
      nowSeconds(),
      whilePending(db, product.id),
    ),
    // batch-unguarded -- a product another message finished is not failed, and
    // the Gave-up row before it is held to the same `pending` (`whilePending`)
    db.update(products).set({ extractionStatus: "failed" }).where(failed),
  ]);
}

/**
 * The product, while it is still `pending`: a failure decided from a read
 * lands only if no other message for it finished in between.
 */
function stillPending(productId: string): SQL | undefined {
  return and(
    eq(products.id, productId),
    eq(products.extractionStatus, "pending"),
  );
}

/**
 * Whether the product is still `pending` as the statement runs: the
 * condition a Gave-up row for it is written under, so the Desk never lists
 * a product another message finished (`giveUpEach`).
 */
function whilePending(db: Db, productId: string): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(products)
      .where(stillPending(productId)),
  );
}

/**
 * Which of a product's snapshots a job may read: one stored at or after
 * `askedAt` (epoch ms) when a person asked, else one fetched after `since`
 * or whose rung is still `none`.
 */
function reusableSnapshot(
  since: number,
  askedAt: number | undefined,
): SQL | undefined {
  return askedAt === undefined
    ? or(
        gt(productSnapshots.fetchedAt, since),
        eq(productSnapshots.rung, "none"),
      )
    : gte(productSnapshots.fetchedAt, askedAt);
}

/**
The newest snapshot of a product `reusableSnapshot` allows, if any.
*/
async function latestSnapshot(
  db: Db,
  productId: string,
  since: number,
  askedAt?: number,
  also?: SQL,
) {
  const reusable = reusableSnapshot(since, askedAt);
  const [row] = await db
    .select()
    .from(productSnapshots)
    .where(and(eq(productSnapshots.productId, productId), reusable, also))
    .orderBy(desc(productSnapshots.fetchedAt))
    .limit(1);
  return row;
}

/**
 * Run the ladder over a stored page and write the result back, updating
 * the snapshot's rung to what this run found — the column's job is to say
 * whether re-running would help, and after a re-run that is a new answer.
 */
async function extractStored(
  deps: EnrichmentDeps,
  turn: ModelTurn | undefined,
  productId: string,
  snapshot: { id: string; url: string },
  html: string,
  link?: ReadLink,
): Promise<ApplyReport | undefined> {
  return extractFrom(
    deps,
    turn,
    productId,
    snapshot,
    html,
    runLadder(new URL(snapshot.url), html),
    link,
  );
}

/**
 * The product a job reads, and the link it read it from: `source_url` as
 * the job found it, which is the `product_links` row the read is recorded
 * on.
 */
interface ReadLink {
  product: ProductRef;
  url: string;
}

/**
 * Everything after the ladder: the model's turn, the recorded rung, the
 * page weighed against the product, the brand's name, the read and the
 * codes on the link, then the write-back.
 *
 * Takes the ladder's result rather than the page alone, because the fetch
 * path already has one — and running the ladder twice over the same
 * megabytes to avoid passing it would be a strange saving.
 *
 * **A page is applied only when it agrees with the product** (owner,
 * 2026-12-11; `pageAgreement`). One that does not changes no name, fact
 * or code: its link is recorded as read but not this product's, so the
 * `reads` pick moves to a link that read OK, and the product is `done`
 * again. Undefined then, as nothing was applied.
 *
 * **The write-back is last**, because it is what marks the product `done`
 * and a redelivery of a `done` product reads nothing. Everything before it
 * is safe to run twice (the rename, the link's read, the codes' insert),
 * so a delivery that fails part-way leaves the product `pending` and the
 * next one does it all again.
 */
async function extractFrom(
  deps: EnrichmentDeps,
  turn: ModelTurn | undefined,
  productId: string,
  snapshot: { id: string; url: string },
  html: string,
  result: LadderResult,
  link?: ReadLink,
): Promise<ApplyReport | undefined> {
  const { extracted } = result;
  const weigh = () =>
    pageAgreement(deps.db, productId, {
      landed: snapshot.url,
      name: extracted.name,
      codes: extracted.codes ?? [],
      gender: extracted.gender,
    });
  const recordRung = (rung: LadderResult["rung"]) =>
    deps.db
      .update(productSnapshots)
      .set({ rung })
      .where(eq(productSnapshots.id, snapshot.id));
  // A page that names itself is weighed before the model is paid (#2289):
  // the model is asked for no code and no gender, and fills only blanks,
  // so its answer cannot change how such a page is weighed. A page with no
  // name waits for the model, which may find one.
  const early = extracted.name === undefined ? undefined : await weigh();
  if (early?.agrees === false) {
    await recordRung(result.rung);
    await setPageAside(deps.db, early.product, link?.url);
    return undefined;
  }
  // The model runs last and only over a blank the deterministic rungs left
  // — see `model/rung.ts`. Unconfigured, it does not run at all and the
  // deterministic answer is the answer, which is the same degradation the
  // proxy fetch makes (law 5).
  // **Every page still here, when one is configured.** There used to be a
  // `requiresModel(result.extracted)` gate here — ask only where the
  // deterministic rungs left the composition blank — and it stopped meaning
  // anything when the last of those rungs gave the field up
  // (2026-09-14): the ladder cannot fill it, so the gate was a condition
  // no input could make false.
  const rung = await rungAfterModel(turn, result, {
    html,
    url: snapshot.url,
  });
  await recordRung(rung);
  const check = early ?? (await weigh());
  if (!check.agrees) {
    await setPageAside(deps.db, check.product, link?.url);
    return undefined;
  }
  // The brand's own page names the product (design 364 §3).
  await takeBrandName(deps.db, productId, snapshot.url, extracted.name);
  if (link !== undefined) {
    await keepRead(deps.db, link, check, extracted.availability);
  }
  return applyExtraction(deps.db, productId, extracted, rung, snapshot.url);
}

/**
 * A page that does not agree with the product: its link read, but not
 * this product's (`read_ok` false), so the `reads` pick moves to a link
 * that read OK; then the product `done` again, while it is still
 * `pending`. A re-read on the Desk (`reextract`) has no link and no claim,
 * and changes nothing.
 */
async function setPageAside(
  db: PrimaryCoreDb,
  product: ProductRef,
  url: string | undefined,
): Promise<void> {
  if (url !== undefined) {
    await recordLinkRead(db, product, url, { ok: false });
  }
  await db
    .update(products)
    .set({ extractionStatus: "done" })
    .where(stillPending(product.id));
}

/**
 * What a read found, on the link it read (design 364 §2), so a page that
 * answered keeps its place in the link's roles; and the page's trusted
 * codes mapped to the product (§4), so the next page carrying one finds
 * it. A code is mapped only when the page's name is near the product's
 * (owner, 2026-12-11), and a style number counts only from a page on the
 * brand's own list, judged by where the page landed (`pageAgreement`).
 */
async function keepRead(
  db: PrimaryCoreDb,
  link: ReadLink,
  check: PageCheck,
  availability: ExtractedProduct["availability"],
): Promise<void> {
  await recordLinkRead(db, link.product, link.url, { ok: true, availability });
  if (check.isNear) await mapPageCodes(db, check);
}

/**
 * A read that landed somewhere denied (R-176), or on the shop's home page
 * (`isHomeLanding`): nothing it found is kept, and the product lets go of
 * the link. Back to `none`, so the next save asks again, and not `failed`,
 * which the sweep would re-drive into the same page.
 *
 * `none` first: a delivery that ends between the two writes leaves the link
 * for the next read to drop again, where the other order would leave a
 * `pending` product with no link, which fails.
 */
async function dropSource(
  db: PrimaryCoreDb,
  product: ProductRef,
  sourceUrl: string,
): Promise<void> {
  // separate-writes -- a stop between leaves the link on a product that is
  // `none`: the next read of it lands there again and drops it
  await db
    .update(products)
    .set({ extractionStatus: "none" })
    .where(eq(products.id, product.id));
  await dropProductLink(db, product, sourceUrl);
}

/**
 * Fetch, store, record, extract, write back. The bytes and the row (as
 * `none`) are written before the ladder reads them (D-31, SA-M32), so a
 * delivery that ends inside the ladder leaves a page the next one reads
 * without fetching.
 *
 * **Where the page landed is checked before anything is kept** (R-176): a
 * denied site or the shop's home page leaves no snapshot and no specs.
 */
async function fetchAndExtract(
  deps: EnrichmentDeps,
  receipt: ReceiptFor<"page-fetch">,
  product: ProductRef,
  sourceUrl: string,
): Promise<"deferred" | undefined> {
  const productId = product.id;
  const stored = await beforeStored(() =>
    fetchAndStore(deps, receipt, product, sourceUrl),
  );
  if (stored === undefined) return undefined;
  const { page, id } = stored;
  // After the page is stored, so the sweep's next try reads it again
  // rather than fetching it again: its rung is still `none`, which keeps
  // it reusable at any age.
  const turn = await claimModelTurn(deps.db, deps.model);
  if (turn === "spent") return "deferred";
  const ladder = deps.ladder ?? runLadder;
  const result = ladder(new URL(page.finalUrl), page.html);
  await extractFrom(
    deps,
    turn,
    productId,
    { id, url: page.finalUrl },
    page.html,
    result,
    { product, url: sourceUrl },
  );
  return undefined;
}

/**
 * The fetch and the stored page, or nothing when the page landed
 * somewhere denied or on the shop's home page.
 */
async function fetchAndStore(
  deps: EnrichmentDeps,
  receipt: ReceiptFor<"page-fetch">,
  product: ProductRef,
  sourceUrl: string,
): Promise<
  { page: Awaited<ReturnType<typeof fetchProductPage>>; id: string } | undefined
> {
  const page = await fetchProductPage(sourceUrl, receipt, {
    fetchImpl: deps.fetchImpl,
    proxyApiKey: deps.proxyApiKey,
    claimProxy: () => claimProxyFor(deps.db, product.id),
  });
  // Denied first, so a denied landing is recorded wherever it lands.
  if (
    (await deps.isLandingDenied(sourceUrl, page.finalUrl)) ||
    isHomeLanding(page.finalUrl)
  ) {
    await dropSource(deps.db, product, sourceUrl);
    return;
  }
  const fetchedAt = Date.now();
  const r2Key = await putSnapshot(product.id, page.html, fetchedAt);
  const id = await recordSnapshot(deps.db, {
    productId: product.id,
    url: page.finalUrl,
    r2Key,
    rung: "none",
    fetchedAt,
  });
  return { page, id };
}

/**
 * No page fetched before the one the product reads was added (design 364
 * §3): a re-read of a brand's link that the sweep re-sends, with no
 * `askedAt`, must not read the retailer's page stored an hour before.
 *
 * **From the second after it was added.** `first_seen_at` is in seconds,
 * rounded down, and a snapshot's `fetched_at` in milliseconds, so a page
 * stored in the same second could be from before the link or after it.
 * Such a page is fetched again rather than trusted.
 */
function fetchedSinceAdded(db: Db, productId: string, sourceUrl: string) {
  const addedMs = db
    .select({ ms: sql<number>`(${productLinks.firstSeenAt} + 1) * 1000` })
    .from(productLinks)
    .where(
      and(
        eq(productLinks.productId, productId),
        eq(productLinks.url, sourceUrl),
      ),
    );
  return gte(productSnapshots.fetchedAt, sql`coalesce((${addedMs}), 0)`);
}

/**
 * The work for a `pending` product: a stored page `latestSnapshot` allows,
 * or a fresh fetch — `deferred` when the hour's fetches or model calls are
 * spent (`spend-limit.ts`), and the row stays `pending` for the hourly
 * sweep.
 */
async function extractPending(
  deps: EnrichmentDeps,
  job: EnrichJob,
  product: ProductRef,
  sourceUrl: string,
): Promise<"deferred" | undefined> {
  const { productId } = job;
  const recent = await latestSnapshot(
    deps.db,
    productId,
    Date.now() - REUSE_WINDOW_MS,
    job.askedAt,
    fetchedSinceAdded(deps.db, productId, sourceUrl),
  );
  if (recent !== undefined) {
    const stored = await readSnapshot(recent.r2Key);
    if (stored !== undefined) {
      const turn = await claimModelTurn(deps.db, deps.model);
      if (turn === "spent") return "deferred";
      await extractStored(deps, turn, productId, recent, stored, {
        product,
        url: sourceUrl,
      });
      return undefined;
    }
  }
  const receipt = await claimPageFetch(deps.db);
  return receipt === undefined
    ? "deferred"
    : fetchAndExtract(deps, receipt, product, sourceUrl);
}

async function processEnrichJob(
  deps: EnrichmentDeps,
  job: EnrichJob,
): Promise<void> {
  const { productId } = job;
  const row = await firstRowWhere(
    deps.db,
    products,
    eq(products.id, productId),
  );
  if (row?.extractionStatus === "done") {
    await rereadIfOwed(deps.db, productId, deps.captureException);
    return;
  }
  if (row?.extractionStatus !== "pending") return;

  try {
    // `String(null)` is "null", which is not a URL. `requestEnrichment` never
    // makes a pending row without one, so a hand-edited row fails here as any
    // bad URL does, and is reported.
    const outcome = await extractPending(deps, job, row, String(row.sourceUrl));
    if (outcome === "deferred") return;
  } catch (error) {
    if (!isTerminalFailure(error)) throw error;
    deps.captureException(error, { surface: "enrichment-fetch", productId });
    const isProxyBusy = error instanceof ProxyBusyError;
    // Before the row is failed, so the sweep's next try has its call.
    if (isProxyBusy) await forgetProductProxyCall(deps.db, productId);
    await markFailed(deps.db, row, error);
    // A page that would not come is a link that did not read (design 364
    // §2), so the product's roles move to a link that did, and the sweep's
    // next try reads that one. A model that could not answer, or a proxy
    // with no room, says nothing of the link.
    if (!isProxyBusy && error instanceof PageFetchError) {
      await recordLinkRead(deps.db, row, String(row.sourceUrl), { ok: false });
    }
    return;
  }
  // Off the Desk's Gave up, and nothing left parked to list (R-119). Not in
  // the write-back's batch, which is the products module's own; if this fails,
  // the redelivery finds the product `done` and leaves the row, which the
  // operator's Retry clears.
  // Only while it has not failed again: another ask can claim the product
  // and be refused before this batch runs, and that failure is not this
  // read's to clear.
  const notFailedSince = and(
    eq(products.id, productId),
    ne(products.extractionStatus, "failed"),
  );
  // separate-writes -- a stop between leaves the product `done`: the redelivery
  // finds it so and asks for the re-read above
  await deps.db.batch([
    gaveUpClear(
      deps.db,
      "enrichment",
      deps.db.select({ id: products.id }).from(products).where(notFailedSince),
    ),
    // batch-unguarded -- a product that failed since keeps what that failure
    // parked, and the clear before this asks the same
    deps.db
      .update(products)
      .set({ extractionError: sql`NULL`, extractionTries: sql`NULL` })
      .where(notFailedSince),
  ]);
  // A save that added the brand's link while this read the retailer's
  // moved `source_url` to it, and could not ask for its read: the product
  // was `pending` then. The brand's page is read now (design 364 §3). Only
  // after the product is `done`, which is what the claim takes; a delivery
  // that ends before it is redelivered, finds the product `done` and asks
  // above.
  await rereadIfOwed(deps.db, productId, deps.captureException);
}

export async function handleEnrichmentBatch(
  batch: MessageBatch,
  deps: EnrichmentDeps,
): Promise<void> {
  await consumeEach(batch, enrichmentMessageSchema, {
    process: (job) =>
      job.type === "enrich"
        ? processEnrichJob(deps, job)
        : processReadJob(deps, job),
    invalidMessage: "invalid enrichment queue message",
    context: contextOf,
    captureException: deps.captureException,
  });
}

function contextOf(job: EnrichmentMessage): Record<string, string> {
  return job.type === "enrich"
    ? { productId: job.productId }
    : { readId: job.readId };
}

/**
 * Law 6: a job that exhausted its retries lands on the row, in Sentry and,
 * once the system stops retrying it, on the Desk's Gave up. Only a row still
 * `pending` is marked, so a retry that succeeded first is not un-succeeded:
 * the read decides, and the update re-checks.
 *
 * Inside the product's first day it is parked as `markFailed` parks one, with
 * no error, since the DLQ is not handed one.
 */
export async function handleEnrichmentDlqBatch(
  batch: MessageBatch,
  deps: EnrichmentDeps,
  tries: number,
): Promise<void> {
  await dlqBatchHandler(
    batch,
    enrichmentMessageSchema,
    deps,
    tries,
    `dead-lettered job on ${batch.queue}`,
    async (job) => {
      // A read that gave up is a miss: its row says so, and nothing waits
      // on it past its deadline to be listed (design 318).
      if (job.type === "read-link") {
        await markReadFailed(deps, job.readId);
        return;
      }
      const { productId } = job;
      const row = await firstRowWhere(
        deps.db,
        products,
        eq(products.id, productId),
      );
      if (row?.extractionStatus !== "pending") return;
      // Parked here and nothing returned: one statement, so no batch to
      // join, and no row to write yet.
      if (row.createdAt > abandonedBefore()) {
        await deps.db
          .update(products)
          .set({
            extractionStatus: "failed",
            extractionError: sql`NULL`,
            extractionTries: sql`coalesce(${products.extractionTries}, 0) + ${tries}`,
          })
          .where(stillPending(productId));
        return;
      }
      return {
        subject: { kind: "enrichment", subjectId: productId },
        onlyIf: whilePending(deps.db, productId),
        writes: [
          // batch-unguarded -- a product no longer pending is not failed, and
          // the Gave-up row this write rides with is held to the same condition
          // (`onlyIf`)
          deps.db
            .update(products)
            .set({ extractionStatus: "failed" })
            .where(stillPending(productId)),
        ],
      };
    },
  );
}

/**
 * Re-run the ladder and the model over the latest stored page without
 * refetching, so a better parser or model is retroactive (D-31). Nothing when
 * there is no stored page to read, when the ladder refuses it (a
 * `PageFetchError`), or when it does not agree with the product
 * (`pageAgreement`).
 */
export async function reextract(
  deps: EnrichmentDeps,
  productId: string,
): Promise<ApplyReport | undefined> {
  const latest = await latestSnapshot(deps.db, productId, 0);
  if (latest === undefined) return undefined;
  const html = await readSnapshot(latest.r2Key);
  if (html === undefined) return undefined;
  try {
    return await extractStored(
      deps,
      operatorTurn(deps.model),
      productId,
      latest,
      html,
    );
  } catch (error) {
    if (error instanceof PageFetchError) return undefined;
    throw error;
  }
}

/**
 * The model's turn on the Desk's re-run: the operator's own press, so its
 * one call is not counted against the hour's (owner, 2026-11-21).
 */
function operatorTurn(model: EnrichmentDeps["model"]): ModelTurn | undefined {
  return model === undefined
    ? undefined
    : { model, receipt: new Uncounted("operator") };
}
