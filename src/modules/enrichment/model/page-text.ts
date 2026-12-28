import { readableText, readPage } from "../html";

/**
 * A page as prose, for a model to read: the tokenizer's text nodes, with
 * scripts and styles left out, cut to a budget, since the words are what a
 * token bill is spent on.
 *
 * **Characters, not tokens**, so no model's tokenizer is shipped: the ratio
 * is stable enough, 2.5 to 3.6 characters a token across the eval corpus.
 *
 * **40,000 is measured.** A product page carries reviews, and the corpus
 * runs to 30,783 characters of prose; one page states its composition at
 * character 25,646. A cap below that asks the model about an answer it was
 * never shown.
 *
 * Nodes are kept whole, in order: a composition arrives as one text node,
 * and cutting mid-node turns a fact into a fragment.
 */
const MAX_CHARS = 40_000;

/**
 * Longer than this, a "text node" is not prose: Tracksmith's page carries
 * nodes of 129,000 to 168,000 characters of data, and one would spend the
 * whole budget. 8,000 is roughly two thousand words, longer than any real
 * description in the corpus and far below the blobs.
 */
const MAX_NODE_CHARS = 8000;

/**
 * A raw node longer than this is skipped before it is decoded (SA-L04):
 * sixteen times a node that fits, far more than entities add to any real
 * description, and short of the blobs above (Tracksmith's are 129,000
 * characters and up), which are never kept and are no longer decoded.
 */
export const MAX_RAW_NODE_CHARS = MAX_NODE_CHARS * 16;

export function pageTextFor(html: string): string {
  const kept: string[] = [];
  let total = 0;
  for (const node of readPage(html).text) {
    if (node.length > MAX_RAW_NODE_CHARS) continue;
    // Decoded to a fixed point: a page's `&amp;` is often double-encoded,
    // and a model shown `polyester &amp;amp; 9% spandex` copies that into
    // `verbatim`.
    const text = readableText(node);
    if (
      text === "" ||
      // `continue`, never `break`: a node that does not fit is one node,
      // and the page's real copy is usually still to come.
      text.length > MAX_NODE_CHARS ||
      total + text.length > MAX_CHARS
    )
      continue;
    kept.push(text);
    total += text.length + 1;
  }
  return kept.join("\n");
}
