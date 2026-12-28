import type { ExtractedProduct, ProductCode } from "../../lib/contracts";
import type { productSnapshots } from "../../db/schema-core";
import { fillBlanksFrom } from "./extracted";
import { distinctCodes } from "./rungs/codes";
import { jsonLdExtractor } from "./rungs/jsonld";
import { openGraphExtractor } from "./rungs/og";
import { shopifyExtractor } from "./rungs/shopify";

type Rung = typeof productSnapshots.$inferInsert.rung;

/**
 * The deterministic ladder: declared data first, inferred data last.
 *
 * JSON-LD is a shop saying what a product *is*. Shopify's own JSON is the
 * platform saying it. Open Graph is a preview card. They are tried in that
 * order because that is the order of how much the page meant it.
 */
const RUNGS = [jsonLdExtractor, shopifyExtractor, openGraphExtractor];

export interface LadderResult {
  extracted: ExtractedProduct;
  /**
  How far down the ladder we had to go to learn anything new.
  */
  rung: Rung;
}

/**
 * Run every rung, keeping the best answer for each field.
 *
 * **The recorded rung is the deepest that contributed, not the highest**: it
 * tells a later reader whether re-running a better parser or model would help
 * (D-31), and "jsonld" for a name would hide a field that came from lower.
 *
 * `none` means no rung found anything: a page worth looking at by hand.
 */
export function runLadder(url: URL, html: string): LadderResult {
  const extracted: ExtractedProduct = {};
  let rung: Rung = "none";
  const codes: ProductCode[] = [];

  for (const extractor of RUNGS) {
    const found = extractor.extract(url, html);
    if (found === undefined) continue;
    if (fillBlanksFrom(extracted, found) > 0) rung = extractor.rung;
    codes.push(...(found.codes ?? []));
  }
  // **Codes are every rung's, not the first's** (design 364 §4): a page's
  // JSON-LD may carry its style number while its Shopify payload carries
  // each variant's GTIN, and any one of them settles a match.
  if (codes.length > 0) extracted.codes = distinctCodes(codes);

  // **No rung here produces a composition**: `fabricComposition` has one
  // source, the model the consumer runs after this. A pass over the page's
  // text for percentages lost all but the first section of a garment, and
  // once answered with marketing copy.

  return { extracted, rung };
}
