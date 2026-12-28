/**
 * The tap-list write path (docs/product.md O3): keys picked from the starter
 * list (`./tap-list-data`) become generic closet items.
 */

import type { PrimaryCoreDb } from "../../env";
import { z } from "zod";

import { garmentSchema } from "../../lib/contracts";
import type { TapListSelection } from "../../lib/contracts";
import { createItem } from "./service";
import type { WardrobeItemRow } from "./service";
import { climateBands, tapList } from "./tap-list-data";
import type { ClimateBand, TapListEntry } from "./tap-list-data";

export { climateBands, tapList, TAP_LIST_FOLD } from "./tap-list-data";
export { isTapListPlaceholder } from "./tap-list-placeholder";
export type { ClimateBand, TapListEntry } from "./tap-list-data";

export const climateBandSchema = z.enum(climateBands);

function findEntry(key: string): TapListEntry | undefined {
  return tapList().find((candidate) => candidate.key === key);
}

/**
 * The list as one band sees it: same rows, its own order. The band is a sort
 * key and never a filter.
 */
export function tapListFor(band: ClimateBand): TapListEntry[] {
  // `toSorted`, not `sort`, which would reorder the table itself if
  // `tapList()` ever returned a shared array.
  return tapList().toSorted((a, b) => a.rank[band] - b.rank[band]);
}

/**
 * Re-exported, not declared: O3's form needs the same schema and a component
 * cannot import this module's barrel. It carries no band, because a key means
 * the same in every band.
 */
export { tapListSelectionSchema } from "../../lib/contracts";
export type { TapListSelection } from "../../lib/contracts";

/**
 * Creates one `origin='taplist'` wardrobe item per selected key. Unknown
 * keys are skipped rather than failing the whole batch — onboarding never
 * blocks on a stale client-side list.
 */
export async function addFromTapList(
  db: PrimaryCoreDb,
  userId: string,
  selection: TapListSelection,
): Promise<WardrobeItemRow[]> {
  const created: WardrobeItemRow[] = [];
  // Deduped here, not only by the screen's `Set`: the server has to survive a
  // payload the screen did not build. It also bounds the work by the table's
  // length rather than by how many keys were sent.
  const distinct = new Set(selection.keys);
  for (const key of distinct) {
    const found = findEntry(key);
    if (!found) continue;
    const parsed = garmentSchema.parse(found.garment);
    created.push(
      await createItem(
        db,
        userId,
        parsed,
        "taplist",
        `${selection.idempotencyKey}:${key}`,
      ),
    );
  }
  return created;
}
