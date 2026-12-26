import { z } from "zod";

import type { ExtractedProduct, PageExtractor } from "../../../lib/contracts";
import {
  genderOfWord,
  type ProductGender,
} from "../../../lib/contracts/product-genders";
import { textUpTo } from "../../../lib/sized";
import { MAX_BYTES } from "../bounds";
import { someExtracted, textAt } from "../extracted";
import { parseJson, readPage } from "../html";
import { jsonLdAvailability, jsonLdCodes } from "./codes";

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
 * Find the Product node anywhere in a document.
 *
 * A page may publish one node, a list, or an `@graph` holding a dozen —
 * Organization, BreadcrumbList, WebPage, and the Product among them. Walking
 * is the only shape-agnostic way, and the depth bound keeps a hostile
 * document from costing us the isolate.
 */
function findProduct(value: unknown, depth = 0): object | undefined {
  if (depth > 6) return undefined;
  if (isProduct(value)) return value;
  if (typeof value !== "object" || value === null) return undefined;
  for (const item of Object.values(value)) {
    const found = findProduct(item, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * The facts a product node declares. **Not** `material`: composition has
 * one source, the model rung, which reads it better than a parse of this
 * field did.
 */
function productFrom(node: object): ExtractedProduct | undefined {
  const codes = jsonLdCodes(node);
  const audience = first(Reflect.get(node, "audience"));
  return someExtracted({
    name: textAt(node, "name"),
    brand: firstOf(NAMED, Reflect.get(node, "brand")),
    categoryHint: textAt(node, "category"),
    imageUrl: firstOf(LINKED, Reflect.get(node, "image")),
    codes: codes.length > 0 ? codes : undefined,
    availability: jsonLdAvailability(node),
    gender: audienceGender(audience),
  });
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
  extract(_url, html): ExtractedProduct | undefined {
    for (const { attribs, body } of readPage(html).scripts) {
      // Case-folded: the type is a MIME string, and shops write it both ways.
      if (attribs.type?.toLowerCase() !== LD_TYPE) continue;
      const node = findProduct(parseJson(body));
      if (node === undefined) continue;
      const extracted = productFrom(node);
      if (extracted !== undefined) return extracted;
    }
    return undefined;
  },
};
