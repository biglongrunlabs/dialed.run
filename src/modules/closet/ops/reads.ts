/**
 * The closet's reads that the web's server functions and the app's `/v1`
 * rows both call (design 374, the owner's ruling on #1910): the closet as
 * the grid lists it, and one piece in full. They read through the
 * closet's own helpers in `../service`, which stay there.
 */
import type { drizzle } from "drizzle-orm/d1";

import {
  closetRows,
  getItemDetail,
  getItemsByIds,
  shouldIncludeByConditionFilters,
  shouldIncludeByPerformanceFilter,
  viewsOf,
  type ClosetFilters,
  type ClosetListing,
  type ItemDetail,
  type PairedItem,
} from "../service";
import { viewerZone } from "../../notifications";
import { shouldIncludeByTempFilter } from "../filters";

type Db = ReturnType<typeof drizzle>;

/**
 * The closet as the grid lists it: each piece that `filters` admits, in
 * the order the closet keeps, and how many pieces there were before the
 * filters that only a view can apply.
 */
export async function listItems(
  db: Db,
  userId: string,
  filters: ClosetFilters = {},
): Promise<ClosetListing> {
  const rows = await closetRows(db, userId, filters);
  const all = await viewsOf(db, userId, rows);
  const views = all.filter(
    (view) =>
      shouldIncludeByConditionFilters(view.effective, filters) &&
      shouldIncludeByPerformanceFilter(view, filters) &&
      shouldIncludeByTempFilter(view.tempRange, filters),
  );

  return { items: views, totalCount: rows.length };
}

/**
 * Garment detail in full: the detail, and its pairs with their names.
 *
 * Here rather than in `getItemFn`, because matching the named rows back to
 * the counts is a decision — the order is the count's, not the query's —
 * and `functions.ts` is where no test can reach one (R-41). A pair whose
 * row is gone (another runner's, or deleted) simply drops out.
 *
 * And the runner's home zone, for the day the piece was retired
 * (R-96 (3), #1618): read on the server, so that day does not move once
 * the page loads, and only for a retired piece, since no other shows one.
 */
export async function getItemDetailWithPairs(
  db: Db,
  userId: string,
  itemId: string,
): Promise<
  ItemDetail & { pairedItems: PairedItem[]; homeZone: string | undefined }
> {
  const detail = await getItemDetail(db, userId, itemId);
  // in-list-bounded -- at most PAIRS_WITH_LIMIT pairs, which topPairs cuts the list to
  const pairs = detail.performance?.pairsWith ?? [];
  const rows = await getItemsByIds(
    db,
    userId,
    pairs.map((pair) => pair.itemId),
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const pairedItems = pairs.flatMap((pair) => {
    const item = byId.get(pair.itemId);
    return item === undefined ? [] : { item, count: pair.count };
  });
  const viewer = detail.item.retired ? await viewerZone(db, userId) : undefined;
  return { ...detail, pairedItems, homeZone: viewer?.homeZone };
}
