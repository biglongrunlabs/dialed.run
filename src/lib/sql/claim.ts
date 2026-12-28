import { and, eq, inArray, type Column, type SQL } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import type {
  SQLiteTable,
  SQLiteUpdateSetSource,
} from "drizzle-orm/sqlite-core";

type Db = ReturnType<typeof drizzle>;

/**
 * Claim, then work (law 2): move one row's status forward, and learn whether
 * this caller moved it. `UPDATE … WHERE status IN (…)` lets exactly one of two
 * racing callers see a row change, and only that one does the work. The caller
 * hands in the transition, so a state machine stays spelled out where it
 * lives.
 */
export async function didClaim<TTable extends SQLiteTable>(
  db: Db,
  table: TTable,
  key: { id: Column; status: Column },
  id: string,
  from: readonly string[],
  set: SQLiteUpdateSetSource<TTable>,
  also?: SQL,
): Promise<boolean> {
  const rows = await db
    .update(table)
    .set(set)
    .where(and(eq(key.id, id), inArray(key.status, from), also))
    .returning();
  return rows.length > 0;
}
