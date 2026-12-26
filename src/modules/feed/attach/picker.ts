/**
 * A2's and A2b's picker: the closet by UI group, with a match count for each.
 * A piece matches when its own range contains the run's feels-like, never its
 * air (D-212), so a range is read as feels-like. A piece with no range is
 * `[UNTESTED]`, and matches rather than being hidden.
 */
import { and, eq, inArray, or } from "drizzle-orm";

import { wardrobeItems } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { photoUrlFor, typeWordOf, type WardrobeItemRow } from "../../closet";
import type { Conditions } from "../conditions";
import type { UiGroup } from "../groups";
import { uiGroupFor } from "../groups";

interface PickerItem {
  id: string;
  name: string;
  brand: string | null;
  category: WardrobeItemRow["category"];
  layer: WardrobeItemRow["layer"];
  matches: boolean;
  untested: boolean;
  /**
   * A retired piece already on the kit, which only Change pieces is handed
   * (`onKit`): drawn at its group's end with a RETIRED mark (R66·387).
   */
  retired: boolean;
  /**
   * The tile's photo, or nothing when the piece has none and the tile draws
   * the hatch.
   */
  photo: string | undefined;
  /**
   * The word the hatch carries, the piece's type before its category
   * (`typeWordOf`), so an outer-layer shell with a type does not say TOP
   * under OUTER.
   */
  typeWord: string;
}

export interface PickerGroup {
  group: UiGroup;
  items: PickerItem[];
  matchCount: number;
  hiddenByFilterCount: number;
}

/**
 * The runner's closet, grouped and matched. Retired pieces are left out, since
 * one never joins a new kit, except `onKit`'s: the pieces a logged kit already
 * holds, which a save from Change pieces would otherwise drop without a word.
 */
export async function pickerGroups(
  userId: string,
  conditions: Conditions | undefined,
  onKit?: readonly string[],
): Promise<PickerGroup[]> {
  const database = coreDb();
  const live = eq(wardrobeItems.retired, false);
  const inCloset =
    onKit === undefined
      ? live
      : // in-list-bounded -- the pieces on one kit, at most MAX_KIT_ITEMS (feed/inputs.ts)
        or(live, inArray(wardrobeItems.id, [...onKit]));
  const items = await database
    .select()
    .from(wardrobeItems)
    .where(and(eq(wardrobeItems.userId, userId), inCloset));

  const byGroup = new Map<UiGroup, PickerItem[]>();
  for (const item of items) {
    const group = uiGroupFor(item.category, item.layer);
    const { estTempLowC, estTempHighC } = item;
    const hasRange = estTempLowC !== null && estTempHighC !== null;
    const isMatches =
      conditions === undefined ||
      estTempLowC === null ||
      estTempHighC === null ||
      (estTempLowC <= conditions.feelsLikeC &&
        conditions.feelsLikeC <= estTempHighC);
    const list = byGroup.get(group) ?? [];
    list.push({
      id: item.id,
      name: item.name,
      brand: item.brand,
      category: item.category,
      layer: item.layer,
      matches: isMatches,
      untested: !hasRange,
      retired: item.retired,
      photo: photoUrlFor(item),
      typeWord: typeWordOf(item.category, item.type),
    });
    byGroup.set(group, list);
  }

  return [...byGroup].map(([group, groupItems]) => {
    const matching = groupItems.filter((i) => i.matches);
    const nonMatching = groupItems.filter((i) => !i.matches);
    return {
      group,
      // A retired piece last in its group (R66·387), the matches first
      // among the rest.
      items: [...matching, ...nonMatching].toSorted(
        (a, b) => Number(a.retired) - Number(b.retired),
      ),
      matchCount: matching.length,
      hiddenByFilterCount: nonMatching.length,
    };
  });
}
