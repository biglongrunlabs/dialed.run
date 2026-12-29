import { z } from "zod";

import {
  storedFieldSchemas,
  type ExtractedProduct,
  type PageExtractor,
} from "../../../lib/contracts";
import {
  genderOfWord,
  type ProductGender,
} from "../../../lib/contracts/product-genders";
import { textUpTo } from "../../../lib/sized";
import { MAX_BYTES } from "../bounds";
import { someExtracted, textAt } from "../extracted";
import { parseJson, readPage, type PageRead } from "../html";
import { jsonLdAvailability, jsonLdCodes } from "./codes";
import { openGraph, wordsOf } from "./og";

/**
 * The JSON-LD rung: schema.org `Product`, first in the ladder because it is
 * the shop itself declaring the name and the brand.
 *
 * **Every field is a trust boundary and each is parsed alone.** This is JSON
 * from a page we do not control. Parsed as one object, a shop publishing
 * `name: 42` would lose its brand and image too.
 */

const LD_TYPE = "application/ld+json";

/**
 * schema.org is permissive about shape: a value may be a string, an object
 * carrying `name`/`url`, or a list of either. Each reduces to one string.
 */
const NAMED = z.union([
  textUpTo(MAX_BYTES),
  z.object({ name: textUpTo(MAX_BYTES) }).transform((value) => value.name),
]);

const LINKED = z.union([
  textUpTo(MAX_BYTES),
  z.object({ url: textUpTo(MAX_BYTES) }).transform((value) => value.url),
]);

/**
 * The value, or a list's first entry: only that one is parsed, so a list
 * costs one entry's read however long it is, and a bad entry later in it
 * does not cost the first.
 */
function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function firstOf<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  return schema.safeParse(first(value)).data;
}

/**
 * The schema.org types that describe a product we can read. `ProductGroup`
 * is the type for a product with variants (sizes and colours), which most
 * garments are, so `Product` alone would skip the richest pages.
 */
const PRODUCT_TYPES = new Set(["product", "productgroup", "productmodel"]);

/**
 * The local name of a schema.org type, with any namespace removed.
 *
 * Shops write it as `Product`, `schema:Product`, or a full
 * `https://schema.org/Product`, so the last colon- or slash-separated
 * segment is the only part that identifies it.
 */
function localType(value: string): string {
  const cut = Math.max(value.lastIndexOf(":"), value.lastIndexOf("/"));
  return value.slice(cut + 1).toLowerCase();
}

/**
Is this node a product? `@type` may be a string or a list of them.
*/
function isProduct(value: unknown): value is object {
  if (typeof value !== "object" || value === null) return false;
  const type: unknown = Reflect.get(value, "@type");
  return typeof type === "string"
    ? PRODUCT_TYPES.has(localType(type))
    : Array.isArray(type) &&
        type.some(
          (one) => typeof one === "string" && PRODUCT_TYPES.has(localType(one)),
        );
}

/**
 * Every Product node in a document, outermost only and in document order.
 *
 * A page may publish one node, a list, or an `@graph` holding a dozen —
 * Organization, BreadcrumbList, WebPage, and the Product among them. Walking
 * is the only shape-agnostic way, and the depth bound keeps a hostile
 * document from costing us the isolate. A Product inside another (a variant,
 * a related one) is part of it, not one of its own.
 */
function productsIn(value: unknown, depth = 0): object[] {
  if (depth > 6) return [];
  if (isProduct(value)) return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap((item) => productsIn(item, depth + 1));
}

/**
 * The page's own product, of the readable ones it declares, or undefined
 * for none.
 *
 * A retailer may mark up the products it recommends beside the page's own,
 * and ahead of it (#1758), so the first is not always the page's. Three
 * signs tell them apart, strongest first: it says it lives at this address,
 * the page's title names it, it is the one with reviews. A sign no product
 * shows says nothing, and one several show leaves those to the next. What
 * is still tied goes to the first.
 */
function ownProduct(
  url: URL,
  page: PageRead,
  declared: readonly Declared[],
): Declared | undefined {
  const titleWords = new Set(
    [openGraph(page.metas).get("title"), page.title]
      .filter((title) => title !== undefined)
      .flatMap((title) => wordsOf(title)),
  );
  const signs: ((one: Declared) => boolean)[] = [
    ({ node }) => isAt(url, node),
    ({ extracted }) => isNamedBy(titleWords, extracted.name),
    ({ node }) =>
      ["aggregateRating", "review"].some(
        (key) => Reflect.get(node, key) !== undefined,
      ),
  ];
  let left = declared;
  for (const hasSign of signs) {
    const shown = left.filter((one) => hasSign(one));
    if (shown.length > 0) left = shown;
  }
  return left[0];
}

interface Declared {
  readonly node: object;
  readonly extracted: ExtractedProduct;
}

/**
 * Whether a product's `url` or `@id` is this page. The query and the hash
 * are left out: they pick a variant or a node on the page (`#product`). A
 * field it does not give reads as the text "undefined", an address beside
 * the page's that no page has.
 */
function isAt(url: URL, node: object): boolean {
  return ["url", "@id"].some((key) => {
    const at = URL.parse(String(textAt(node, key)), url);
    return at?.host === url.host && pathOf(at) === pathOf(url);
  });
}

function pathOf({ pathname }: URL): string {
  return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

/**
 * Whether the page's title names a product: every word of its name is
 * there. Every, because a recommended product is often the page's own with
 * a word more ("… No Show Tab 3-Pair Pack").
 */
function isNamedBy(
  titleWords: ReadonlySet<string>,
  name: string | undefined,
): boolean {
  if (name === undefined) return false;
  const words = wordsOf(name);
  return words.length > 0 && words.every((word) => titleWords.has(word));
}

/**
 * The facts a product node declares. **Not** `material`: composition has
 * one source, the model rung, which reads it better than a parse of this
 * field did.
 */
function productFrom(
  node: object,
  stored: ReturnType<typeof storedFieldSchemas>,
): ExtractedProduct | undefined {
  const codes = jsonLdCodes(node);
  const audience = first(Reflect.get(node, "audience"));
  return someExtracted(
    {
      name: textAt(node, "name"),
      brand: firstOf(NAMED, Reflect.get(node, "brand")),
      categoryHint: textAt(node, "category"),
      imageUrl: firstOf(LINKED, Reflect.get(node, "image")),
      codes: codes.length > 0 ? codes : undefined,
      availability: jsonLdAvailability(node),
      gender: audienceGender(audience),
    },
    stored,
  );
}

/**
 * A `suggestedMinAge` below this names a kids' cut: an adult's cut names 13
 * or more, when it names an age at all.
 */
const KIDS_BELOW_AGE = 13;

/**
 * The gender a product's `audience` names (design 369 §2): kids' when its
 * `audienceType` is a kids' word or its `suggestedMinAge` is a child's,
 * else its `suggestedGender` (`male`, `female`, `unisex`, as a word or a
 * schema.org address). A boys' cut is kids', whatever its gender says.
 */
export function audienceGender(audience: unknown): ProductGender | undefined {
  // A child's age is the whole test, so it is the bound: any other
  // number, or none, names no kids' cut.
  const isChildsAge = z
    .number()
    .lt(KIDS_BELOW_AGE)
    .safeParse(
      typeof audience === "object" && audience !== null
        ? Reflect.get(audience, "suggestedMinAge")
        : undefined,
    ).success;
  // A field it does not give reads as the text "undefined", no gender word.
  const audienceType = String(textAt(audience, "audienceType"));
  const suggested = localType(String(textAt(audience, "suggestedGender")));
  const isKids = genderOfWord(audienceType) === "kids" || isChildsAge;
  return isKids ? "kids" : genderOfWord(suggested);
}

export const jsonLdExtractor: PageExtractor = {
  rung: "jsonld",
  extract(url, html): ExtractedProduct | undefined {
    const page = readPage(html);
    const declared: Declared[] = [];
    // Once for the page, which may list any number of products.
    const stored = storedFieldSchemas();
    for (const { attribs, body } of page.scripts) {
      // Case-folded: the type is a MIME string, and shops write it both ways.
      if (attribs.type?.toLowerCase() !== LD_TYPE) continue;
      const nodes = productsIn(parseJson(body));
      for (const node of nodes) {
        const extracted = productFrom(node, stored);
        if (extracted !== undefined) declared.push({ node, extracted });
      }
    }
    // None when no block held a Product this rung could read.
    return ownProduct(url, page, declared)?.extracted;
  },
};
