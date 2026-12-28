import { and, eq, gte, inArray, sql } from "drizzle-orm";

import type { PrimaryCoreDb } from "../../env";
import { products, wardrobeItems } from "../../db/schema-core";
import {
  garmentCategoriesInOrder,
  garmentTypesFor,
  hasGarmentAttribute,
} from "../../lib/contracts/garment-fields";

const LAYERED = garmentCategoriesInOrder.filter((category) =>
  hasGarmentAttribute(category, "layer"),
);

/**
 * Each type the closet knows, as `category:type` beside the category it
 * belongs to, read from the garment contract: a type fits a piece only
 * when its pair is here.
 */
const TYPE_PAIRS = garmentCategoriesInOrder.flatMap((category) =>
  garmentTypesFor(category).map((type) => `${category}:${type}`),
);

/**
 * The product's type and layer, onto the pieces saved since `since` that
 * have none: a piece saved while its link was read keeps filling its empty
 * fields (Design 390.2). Only these two, which are the piece's own columns;
 * weight, fabric and the switches reach it as the product's defaults
 * (D-27). `coalesce` keeps what a column holds, and a type or layer the
 * piece's category does not have is not written.
 */
export async function fillPiecesSavedSince(
  db: PrimaryCoreDb,
  productId: string,
  since: number,
): Promise<void> {
  const own = (column: typeof products.type | typeof products.layer) =>
    sql`(SELECT ${column} FROM ${products} WHERE ${products.id} = ${productId})`;
  const typeFits = inArray(
    sql`${wardrobeItems.category} || ':' || ${own(products.type)}`,
    TYPE_PAIRS,
  );
  const layerFits = inArray(wardrobeItems.category, LAYERED);
  await db
    .update(wardrobeItems)
    .set({
      type: sql`coalesce(${wardrobeItems.type}, CASE WHEN ${typeFits} THEN ${own(products.type)} END)`,
      layer: sql`coalesce(${wardrobeItems.layer}, CASE WHEN ${layerFits} THEN ${own(products.layer)} END)`,
    })
    .where(
      and(
        eq(wardrobeItems.productId, productId),
        gte(wardrobeItems.createdAt, since),
      ),
    );
}
