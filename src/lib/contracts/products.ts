/**
 * Products — one section of the shared contracts, re-exported whole by
 * `../contracts.ts`. Import from there, not from here.
 */
import { z } from "zod";

import { listUpTo, textUpTo } from "../sized";
import {
  httpsUrlSchema,
  MAX_PRODUCT_LINK_LENGTH,
  productLinkSchema,
} from "./common";
import { allGarmentTypes } from "./garment-fields";
import { layeredAttributes } from "./garments";
import { PRODUCT_GENDERS } from "./product-genders";
import { LINK_AVAILABILITIES, PRODUCT_CODE_KINDS } from "./product-links";

/**
 * A product's own brand and name bounds, shared by `productDraftSchema` and
 * the fields an extraction may store (`storedFieldSchemas`). The name's is
 * not the garment name's cap (80).
 */
export const brandNameSchema = z.string().min(1).max(60);
export const productNameSchema = z.string().min(1).max(120);

export const productDraftSchema = z.object({
  brand: brandNameSchema,
  name: productNameSchema,
  sourceUrl: productLinkSchema.optional(),
});
export type ProductDraft = z.infer<typeof productDraftSchema>;

/**
 * The longest text an extraction holds in any field, and the most entries
 * in any of its lists: well past what any field is stored at (a
 * composition's 500 characters, `COMPOSITION_LIMITS` below), so a row an
 * earlier deploy wrote reads back, while a page's read still states a
 * size.
 */
export const EXTRACTED_TEXT_MAX = 8192;
export const EXTRACTED_LIST_MAX = 100;

/**
Multi-part by design (D-34): `verbatim` is kept exactly as published.
*/
const fabricMaterialSchema = z.object({
  material: textUpTo(EXTRACTED_TEXT_MAX),
  pct: z.number().min(0).max(100).optional(),
});
export const fabricPartSchema = z.object({
  part: textUpTo(EXTRACTED_TEXT_MAX).optional(),
  materials: listUpTo(fabricMaterialSchema, EXTRACTED_LIST_MAX).min(1),
});
export const fabricCompositionSchema = z.object({
  verbatim: textUpTo(EXTRACTED_TEXT_MAX),
  parts: listUpTo(fabricPartSchema, EXTRACTED_LIST_MAX).optional(),
});
export type FabricComposition = z.infer<typeof fabricCompositionSchema>;

/**
 * What `products.fabric_parts` holds, on the way back out. The column is
 * `text`, so a read is a trust boundary though the write was ours: a row
 * may be an older deploy's, or written by hand.
 */
export const fabricPartsSchema = listUpTo(fabricPartSchema, EXTRACTED_LIST_MAX);
export type FabricPart = z.infer<typeof fabricPartSchema>;

/**
 * One product code a page carries (design 364 §4): a GTIN, already checked
 * and written as 14 digits, or a style number as the page wrote it, in
 * upper case. Held to a length no real code comes near.
 */
export const productCodeSchema = z.object({
  kind: z.enum(PRODUCT_CODE_KINDS),
  code: z.string().min(1).max(64),
});
export type ProductCode = z.infer<typeof productCodeSchema>;

/**
 * The most codes one page's read keeps: a product with every size in
 * every colour can list hundreds of GTINs, and any one of them finds it.
 */
export const MAX_PRODUCT_CODES = 100;

/**
 * What the extraction ladder emits; every field independently optional.
 *
 * The attributes are a garment's own (`layeredAttributes`), and `type`
 * (design 318) is any category's: whether it suits a garment's category
 * is asked where the garment borrows it.
 */
export const extractedProductSchema = z.object({
  name: textUpTo(EXTRACTED_TEXT_MAX).optional(),
  brand: textUpTo(EXTRACTED_TEXT_MAX).optional(),
  categoryHint: textUpTo(EXTRACTED_TEXT_MAX).optional(),
  type: z.enum(allGarmentTypes).optional(),
  fabricComposition: fabricCompositionSchema.optional(),
  ...layeredAttributes,
  imageUrl: httpsUrlSchema.optional(),
  /**
   * The page's product codes (design 364 §4), every variant's mapped up to
   * the product. Matching reads them, and keeps the trusted ones in
   * `product_codes`; `products` has no column for them.
   */
  codes: z.array(productCodeSchema).max(MAX_PRODUCT_CODES).optional(),
  /**
   * What the page's offers said at this read: `linkRoles`' "in stock".
   */
  availability: z.enum(LINK_AVAILABILITIES).optional(),
  /**
   * The gender the page's data names (design 369 §2): JSON-LD's audience,
   * Shopify's tags or product type. Matching weighs it with the name's
   * words and the address; it is never written to a product.
   */
  gender: z.enum(PRODUCT_GENDERS).optional(),
});
export type ExtractedProduct = z.infer<typeof extractedProductSchema>;

/**
 * How much of a fabric composition is kept (owner, 2026-11-21): well past
 * the longest in `eval/gold.json`, 128 characters.
 */
export const COMPOSITION_LIMITS = {
  verbatim: 500,
  parts: 10,
  materials: 10,
  name: 60,
} as const;

/**
The composition schemas above, each string and list held to its limit.
Built on call, with the stored fields below, so their bounds are not
static mutants (design 283).
*/
function storedCompositionSchema() {
  const storedMaterialSchema = fabricMaterialSchema.extend({
    material: fabricMaterialSchema.shape.material.max(COMPOSITION_LIMITS.name),
  });
  const storedPartSchema = fabricPartSchema.extend({
    part: fabricPartSchema.shape.part
      .unwrap()
      .max(COMPOSITION_LIMITS.name)
      .optional(),
    materials: z
      .array(storedMaterialSchema)
      .min(1)
      .max(COMPOSITION_LIMITS.materials),
  });
  return fabricCompositionSchema.extend({
    verbatim: fabricCompositionSchema.shape.verbatim.max(
      COMPOSITION_LIMITS.verbatim,
    ),
    parts: z.array(storedPartSchema).max(COMPOSITION_LIMITS.parts).optional(),
  });
}

/**
 * Each field as it may be stored: its own member of the schema above, and
 * a name and brand no longer than a product's own (SA-L17). A category
 * hint gets a brand's bound, being a word or two; an image's address is
 * no longer than a product link; a composition is held to
 * `COMPOSITION_LIMITS`.
 */
function storedFieldSchemas(): Readonly<Record<string, z.ZodType>> {
  return {
    ...extractedProductSchema.shape,
    name: productNameSchema,
    brand: brandNameSchema,
    categoryHint: brandNameSchema,
    imageUrl: z.string().max(MAX_PRODUCT_LINK_LENGTH).pipe(httpsUrlSchema),
    fabricComposition: storedCompositionSchema(),
  };
}

/**
 * What a page gave, keeping only the fields that pass their own schema
 * (SA-L17): a bad image costs the image, not the name beside it. Each
 * field is kept as its schema parsed it, so a key the schema does not
 * name, inside a composition or a part, is dropped. Every rung's answer
 * passes through here, and so does the ledger a product stores, so
 * nothing is stored that its reader would refuse.
 */
export function validExtracted(
  candidate: Readonly<Partial<Record<keyof ExtractedProduct, unknown>>>,
): ExtractedProduct {
  const valid: ExtractedProduct = {};
  for (const [key, schema] of Object.entries(storedFieldSchemas())) {
    const value: unknown = Reflect.get(candidate, key);
    if (value === undefined) continue;
    const parsed = schema.safeParse(value);
    if (parsed.success) Reflect.set(valid, key, parsed.data);
  }
  return valid;
}

/**
Deterministic rungs (JSON-LD, Shopify JSON, OG) implement this per source.
*/
export interface PageExtractor {
  readonly rung: "jsonld" | "shopify" | "og";
  /**
  `undefined` for "this rung found nothing".
  */
  extract(url: URL, html: string): ExtractedProduct | undefined;
}

/**
 * The LLM rung's shape, without the receipt a call spends. Enrichment
 * implements `CountedExtractionModel` (`modules/enrichment/model/counted.ts`),
 * which adds it.
 */
export interface ExtractionModel {
  extract(pageText: string, hint: { url: string }): Promise<ExtractedProduct>;
}

/**
 * How long a piece waits on its link's read, from the claim, end to end.
 * Past it the read is a miss for whatever was waiting, and nothing it finds
 * later is applied to a piece saved while it ran. Here because F stops
 * polling at it in the client bundle too.
 */
export const READ_DEADLINE_S = 120;
