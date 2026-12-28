import { and, eq, ne } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { wardrobeItems } from "../../db/schema-core";
import type { UiGroup } from "../../lib/contracts";
import { viewsOf, type ClosetItemView } from "./service";

type Db = ReturnType<typeof drizzle>;

/**
 * Every piece in the closet by the group screen C files it in (the view's
 * own `uiGroup`), each group whole and in `nearbyOrder`, so a top worn as an
 * outer layer is in Outer here as there. A group with no pieces is absent.
 */
export type ClosetNearby = Partial<Record<UiGroup, ClosetItemView[]>>;

/**
 * Round 55 · 193's order: pieces in use first, most worn first, then the
 * retired ones. Within a tie, newest first, then by id, so the order is
 * the same on every read.
 */
export function nearbyOrder(a: ClosetItemView, b: ClosetItemView): number {
  const runs = (view: ClosetItemView): number =>
    view.performance?.summary.runCount ?? 0;
  return (
    Number(a.item.retired) - Number(b.item.retired) ||
    runs(b) - runs(a) ||
    b.item.createdAt - a.item.createdAt ||
    b.item.id.localeCompare(a.item.id)
  );
}

/**
 * The runner's whole closet, in no order: `nearbyOrder` decides it all.
 *
 * **Ordered in code, an exception to the D1 rule**: "most worn" comes from
 * the runs history, which `viewsOf` already reads for every piece and no
 * column holds, so no `ORDER BY` here could say it.
 */
export function nearbyStatement(db: Db, userId: string, exceptItemId?: string) {
  return db
    .select()
    .from(wardrobeItems)
    .where(
      and(
        eq(wardrobeItems.userId, userId),
        exceptItemId === undefined
          ? undefined
          : ne(wardrobeItems.id, exceptItemId),
      ),
    );
}

/**
 * The card's groups, from `nearbyStatement`'s rows; on a piece's edit
 * form, without that piece, which is not "already in your closet" beside
 * itself.
 */
export async function closetNearby(
  db: Db,
  userId: string,
  exceptItemId?: string,
): Promise<ClosetNearby> {
  const rows = await nearbyStatement(db, userId, exceptItemId);
  const views = await viewsOf(db, userId, rows);
  return Object.fromEntries(
    Map.groupBy(views.toSorted(nearbyOrder), (view) => view.uiGroup),
  );
}
