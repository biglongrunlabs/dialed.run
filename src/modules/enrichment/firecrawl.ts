import { z } from "zod";

import { textUpTo } from "../../lib/sized";
import { spendReceipt, type ReceiptFor } from "../ops/limits";
import {
  MAX_BYTES,
  PageFetchError,
  ProxyBusyError,
  readCapped,
} from "./bounds";
import { parseJson } from "./html";

/**
 * The page through a proxy, when the shop refuses a Worker. 11 of 14 sampled
 * retailers refuse Cloudflare egress with a 403 and serve the same URL to a
 * laptop, so what is needed is residential egress.
 *
 * `proxy: "auto"` spends the enhanced proxy only on a page the basic one
 * could not fetch: all eight blocked pages came back through the basic one,
 * at one credit each (2026-09-13).
 *
 * With no key the refusal is a failed fetch (law 5).
 */

const ENDPOINT = "https://api.firecrawl.dev/v2/scrape";

/**
 * Longer than the direct fetch's ten seconds, because the proxy fetches and
 * then relays: the eight measured scrapes took two to six seconds.
 */
const PROXY_TIMEOUT_MS = 30_000;

/**
 * The envelope is the page plus JSON escaping plus metadata, so it is read
 * under a cap a little above the page's own. Measured over the eight
 * envelopes: 0.9% to 7.3% over the raw page, so a quarter is generous. The
 * page itself is then held to `MAX_BYTES` in UTF-16 units, so a multi-byte
 * page can pass here a little over the direct path's cap in bytes.
 */
const ENVELOPE_LIMIT = MAX_BYTES + MAX_BYTES / 4;

/**
 * How much of the proxy's own error a failure keeps. The message becomes
 * the Desk row's raw detail (`gave_up.raw_error`) and a Sentry event, and
 * the proxy writes it, not us: law 7 keeps request contents out of both.
 */
const ERROR_EXCERPT_LENGTH = 80;

/**
 * The proxy's error, bounded and made safe to store: any URL loses its
 * query string and fragment (where a signed link carries its token), runs
 * of whitespace and control characters become one space, and what is left
 * is cut to `ERROR_EXCERPT_LENGTH`.
 */
function excerpt(error: string): string {
  return error
    .replaceAll(/(https?:\/\/[^\s?#]*)[?#]\S*/gu, "$1")
    .replaceAll(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, ERROR_EXCERPT_LENGTH);
}

/**
 * The parts of the response we act on, and nothing else. The metadata block
 * carries forty-odd keys copied off the page's meta tags; `statusCode` is
 * the only one a decision turns on. `url` is where the bytes came from after
 * the proxy followed redirects — the field the direct path derives by hand.
 */
// No text in the envelope is longer than the envelope, which is read no
// further than `ENVELOPE_LIMIT`; a status is three digits.
const metadataSchema = z.object({
  statusCode: z.number().lte(999),
  url: textUpTo(ENVELOPE_LIMIT).optional(),
});
const scrapedSchema = z.object({
  success: z.literal(true),
  data: z.object({
    rawHtml: textUpTo(ENVELOPE_LIMIT),
    metadata: metadataSchema,
  }),
});
const failedSchema = z.object({
  success: z.literal(false),
  error: textUpTo(ENVELOPE_LIMIT),
});
/**
 * A plain union, not `discriminatedUnion`: that one throws at *module load*
 * on a malformed member, which the mutation runner reads as zero failures,
 * so the mutants survive.
 */
const scrapeResponseSchema = z.union([scrapedSchema, failedSchema]);

/**
 * What one proxy call is paid with: one of the day's proxy calls, or the
 * owner's eval on their own machine and key (`eval/`).
 */
export type ProxyReceipt = ReceiptFor<"proxy-call" | "owner only">;

export interface ProxiedPage {
  finalUrl: string;
  html: string;
}

/**
 * The page through the proxy, paid with one of the day's proxy calls:
 * the receipt is spent before the proxy is asked, so one receipt is one
 * call.
 */
export async function scrapeThroughProxy(
  url: string,
  apiKey: string,
  receipt: ProxyReceipt,
  fetchImpl: typeof fetch,
): Promise<ProxiedPage> {
  spendReceipt(receipt, "proxy-call");
  const response = await fetchImpl(ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    // `rawHtml` and none of the API's other formats: the snapshot is the page
    // as served, so `reextract` and the model read a page the same way
    // whichever door it came through. Its `json` format would be a second
    // model the eval never measured.
    body: JSON.stringify({ url, formats: ["rawHtml"], proxy: "auto" }),
  });
  // Firecrawl's own answer, never the shop's, which comes in the envelope.
  if (response.status === 429 || response.status === 402) {
    throw new ProxyBusyError(response.status);
  }
  if (!response.ok) {
    throw new PageFetchError(`Proxy returned ${String(response.status)}`);
  }

  const envelope = await readCapped(response, ENVELOPE_LIMIT);
  // A malformed response is a failed fetch, not a crash in the consumer.
  const parsed = scrapeResponseSchema.safeParse(parseJson(envelope));
  if (!parsed.success) {
    throw new PageFetchError("Proxy response did not match its contract");
  }
  const result = parsed.data;
  if (!result.success) {
    throw new PageFetchError(`Proxy failed: ${excerpt(result.error)}`);
  }

  const { rawHtml, metadata } = result.data;
  // The proxy fetched the page; the page itself may still have refused.
  if (metadata.statusCode < 200 || metadata.statusCode >= 300) {
    throw new PageFetchError(
      `Page returned ${String(metadata.statusCode)} through the proxy`,
    );
  }
  // UTF-16 units, not bytes, and that is a floor rather than an estimate: a
  // unit is at least one byte, so anything over here is over in bytes too.
  // The envelope cap above already bounds what a multi-byte page can reach.
  if (rawHtml.length > MAX_BYTES) {
    throw new PageFetchError(`Page exceeded ${String(MAX_BYTES)} bytes`);
  }
  return { finalUrl: metadata.url ?? url, html: rawHtml };
}
