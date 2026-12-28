import type { drizzle } from "drizzle-orm/d1";

import { garmentCategoryLabels } from "../../lib/contracts";
import { isTapListPlaceholder } from "../closet";
import { listItems } from "../closet/ops";
import type { ClosetItemView, WardrobeItemRow } from "../closet";
import { productsForBrand, searchBrands } from "../products";
import type { ShownName } from "../../lib/contracts";

type Db = ReturnType<typeof drizzle>;

/**
One generic garment, as P2.5 offers it.
*/
export interface NameableItem {
  itemId: string;
  /**
  What the tap list called it — "Merino base layer".
  */
  label: string;
  /**
   * The row's second line, as facts `Dotted` draws with a dot and says with a
   * comma: `TOP · GENERIC`, or `SMARTWOOL · NO MODEL`.
   */
  subtitle: readonly string[];
  /**
  The brand and name as stored, which a naming is held to (#1407).
  */
  shown: ShownName;
}

export interface NamingOffer {
  items: readonly NameableItem[];
  /**
  Everything in the closet, named or not — the counter's denominator.
  */
  totalCount: number;
}

/**
 * What P2.5 shows: every generic garment in the closet, in closet order. None
 * is filtered out by a guess at favourites (design §AC rule 01). That rule
 * ranks pieces worn on tagged runs first, but tagging is cut from v1 (D-13), so
 * this is rule 02's one flat list.
 *
 * A named piece is left out, by `namedResult`'s answer, so a row reads the same
 * here as in the result it left behind.
 */
export async function namingOffer(
  db: Db,
  userId: string,
): Promise<NamingOffer> {
  const listing = await listItems(db, userId, {});
  return {
    items: listing.items
      .filter((view) => !namedResult(view.item).isNamed)
      .map((view) => toNameable(view)),
    totalCount: listing.totalCount,
  };
}

/**
 * The Z language's `TOP · GENERIC`, as its facts. Normal case because it
 * renders in mono, which uppercases in CSS and leaves the accessible name
 * readable.
 */
function genericSubtitle(
  category: WardrobeItemRow["category"],
): readonly string[] {
  return [garmentCategoryLabels[category], "Generic"];
}

function toNameable(view: ClosetItemView): NameableItem {
  // `namedResult`'s words, so a brand-only row still on offer reads "SMARTWOOL
  // · NO MODEL" after a reload too.
  const { label, subtitle, shown } = namedResult(view.item);
  return { itemId: view.item.id, label, subtitle, shown };
}

/**
 * What a row says once someone has named it.
 *
 * `isNamed` is design rule 04's other half: **brand-only is a partial
 * answer**, so that row keeps its own name, says `SMARTWOOL · NO MODEL`,
 * and *stays offered*. A model finishes it.
 *
 * A model is a linked product, or — for a runner whose address is not
 * confirmed yet, whose names link nothing until it is (design 133, D-113
 * Q1) — a name that is no longer the tap list's. Their own row reads as
 * named either way: what waits on the address is the shared product, not
 * their answer.
 */
export interface NamedResult {
  label: string;
  /**
  Its facts, drawn with a dot and said with a comma (#1639 A10).
  */
  subtitle: readonly string[];
  isNamed: boolean;
  /**
  The brand and name the piece now has, which its next naming holds.
  */
  shown: ShownName;
}

/**
 * States only what the row holds. Design's three payout lines (§AC3) need a
 * product type, an owner count and tagged runs, and this reads none of them.
 */
export function namedResult(row: WardrobeItemRow): NamedResult {
  return { ...namedLines(row), shown: { brand: row.brand, name: row.name } };
}

function namedLines(row: WardrobeItemRow): Omit<NamedResult, "shown"> {
  const brand = row.brand;
  if (brand === null) {
    return {
      label: row.name,
      subtitle: genericSubtitle(row.category),
      isNamed: false,
    };
  }
  if (row.productId === null && isTapListPlaceholder(row)) {
    return { label: row.name, subtitle: [brand, "No model"], isNamed: false };
  }
  return {
    label: `${brand} ${row.name}`,
    subtitle: [garmentCategoryLabels[row.category], "Matched"],
    isNamed: true,
  };
}

/**
 * Brand and model suggestions for the row being named, in one round trip
 * because both come off the same typed brand: the brands it is a prefix of,
 * curated ones first, and that brand's known products.
 */
export async function namingSuggestions(
  db: Db,
  brand: string,
): Promise<{ brands: string[]; models: string[] }> {
  const [matched, known] = await Promise.all([
    searchBrands(db, brand),
    productsForBrand(db, brand),
  ]);
  return {
    brands: matched.map((row) => row.name),
    models: known.map((row) => row.name),
  };
}
