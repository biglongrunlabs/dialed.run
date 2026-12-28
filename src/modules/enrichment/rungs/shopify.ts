import { z } from "zod";

import type { PageExtractor } from "../../../lib/contracts";
import {
  agreedGender,
  genderNamedBy,
  type ProductGender,
} from "../../../lib/contracts/product-genders";
import { listUpTo, textUpTo } from "../../../lib/sized";
import { MAX_BYTES } from "../bounds";
import { someExtracted, textAt } from "../extracted";
import { parseJson, readPage, type ScriptBlock } from "../html";
import { shopifyAvailability, shopifyCodes } from "./codes";

/**
 * The Shopify rung: the platform's own product JSON, which most themes leave
 * inline in the page. After JSON-LD, which is the shop's own statement, and
 * before Open Graph, which is a preview card.
 *
 * **No second fetch.** `/products/{handle}.json` would be better structured,
 * but a job makes one counted fetch, and that address sits behind the same
 * origin and bot protection.
 */

/**
`<script type="application/json" id="ProductJson-…">` — the full product.
*/
const PRODUCT_JSON_ID = "ProductJson";

/**
 * `var meta = {…};` — ShopifyAnalytics, carrying rather less.
 *
 * The opening is a pattern, since this is JavaScript inside a script body,
 * which no HTML tokenizer reads. The blob's end is found by a scan, not by
 * the pattern (SA-M32): the first `};` on the opening's own line, and when
 * that line has none, the search goes on from the next line, so each line
 * is read once however many openings it holds.
 */
const ANALYTICS_OPENING = /var\s+meta\s*=\s*\{/giu;

/**
 * The `{…}` of the first `var meta = {…};` in a script body.
 */
export function analyticsBlob(body: string): string | undefined {
  const opening = new RegExp(ANALYTICS_OPENING);
  for (
    let match = opening.exec(body);
    match !== null;
    match = opening.exec(body)
  ) {
    const start = match.index + match[0].length - 1;
    const newline = body.indexOf("\n", start);
    const lineEnd = newline === -1 ? body.length : newline;
    const close = body.slice(start, lineEnd).indexOf("};");
    if (close !== -1) return body.slice(start, start + close + 1);
    opening.lastIndex = lineEnd;
  }
  return undefined;
}

const analyticsMeta = z.object({ product: z.unknown() });

function isProductJson(script: ScriptBlock): boolean {
  return script.attribs.id?.startsWith(PRODUCT_JSON_ID) ?? false;
}

function productFrom(html: string): unknown {
  const { scripts } = readPage(html);
  const inline = scripts.find((script) => isProductJson(script));
  if (inline !== undefined) return parseJson(inline.body);

  // One parse rather than three guards: `String()` makes a missing blob
  // unparseable text, and zod fails anything that is not an object, so
  // every bad case takes the same path.
  const blob = scripts
    .map((script) => analyticsBlob(script.body))
    .find((match) => match !== undefined);
  const meta = analyticsMeta.safeParse(parseJson(String(blob)));
  return meta.success ? meta.data.product : undefined;
}

export const shopifyExtractor: PageExtractor = {
  rung: "shopify",
  extract(_url, html) {
    // Per field, like the JSON-LD rung: a shop publishing `title: 42` must
    // not cost us its vendor and image.
    const product = productFrom(html);
    const codes = shopifyCodes(product);

    return someExtracted({
      name: textAt(product, "title"),
      brand: textAt(product, "vendor"),
      categoryHint: textAt(product, "product_type") ?? textAt(product, "type"),
      imageUrl: textAt(product, "featured_image"),
      codes: codes.length > 0 ? codes : undefined,
      availability: shopifyAvailability(product),
      gender: tagsGender(product),
    });
  },
};

/**
 * The longest a Shopify tag is, on every plan (Shopify's help center,
 * "Tags": up to 255 characters).
 */
export const TAG_MAX = 255;

/**
 * The most tags a product's list is read with: forty times the 250 every
 * plan but Plus holds a product to (Shopify's help center, "Tags"). Plus
 * sets no limit, and a list longer than this is read as no tags, which
 * leaves the product type's gender.
 */
export const TAGS_MAX = 10_000;

/**
 * A tag, or the product type, as the rung reads it for a gender: text no
 * longer than any tag Shopify keeps. Anything else names nothing.
 */
function tagSchema() {
  return textUpTo(TAG_MAX).optional().catch(undefined);
}

/**
 * A product with tags: a list, or one comma-separated string in older
 * themes. A bad tag is passed over alone, in either shape.
 */
function taggedSchema() {
  const tag = tagSchema();
  const commaList = textUpTo(MAX_BYTES).transform((list) =>
    list.split(",").map((piece) => tag.parse(piece)),
  );
  const tags = z.union([listUpTo(tag, TAGS_MAX), commaList]);
  return z.object({ tags });
}

/**
 * The gender a Shopify product's tags and product type name (design 369
 * §2): each is a gender word ("Mens", "Women's"), or is led or ended by one
 * ("Women's Tops"). Two that name different genders name none. A type
 * longer than a tag names nothing, as a tag that long does.
 */
export function tagsGender(product: unknown): ProductGender | undefined {
  const tagged = taggedSchema().safeParse(product);
  const type = tagSchema().parse(textAt(product, "product_type"));
  // Tags of no shape, or none, leave the type alone.
  const texts = tagged.success ? [...tagged.data.tags, type] : [type];
  return agreedGender(
    texts.map((text) =>
      typeof text === "string" ? genderNamedBy(text) : undefined,
    ),
  );
}
