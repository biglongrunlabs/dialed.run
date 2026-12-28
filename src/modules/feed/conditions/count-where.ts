import { count } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

/**
 * How many rows match: `COUNT(*)`, one row back, so no matching id is sent only
 * to be counted. Give it a `where` over an index that leads with its column.
 */
export async function countWhere(
  database: DrizzleD1Database<Record<string, unknown>>,
  table: SQLiteTable,
  where: SQL | undefined,
): Promise<number> {
  return countOf(
    await database.select({ n: count() }).from(table).where(where),
  );
}

/**
 * What a `count()` answered. It always answers with one row; summing them
 * says so without a fallback for a row that cannot be missing.
 */
export function countOf(rows: readonly { n: number }[]): number {
  return rows.reduce((total, row) => total + row.n, 0);
}
