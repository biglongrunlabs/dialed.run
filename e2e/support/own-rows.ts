import { eq, inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { outfitEntries } from "../../src/db/schema-core";

/**
 * Deletes every row a user has in each of `tables`, in the order given: a
 * spec's clean-up for an account that is its own.
 */
export async function deleteOwnRows(
  core: DrizzleD1Database,
  userId: string,
  tables: readonly (SQLiteTable & { userId: SQLiteColumn })[],
): Promise<void> {
  for (const table of tables) {
    await core.delete(table).where(eq(table.userId, userId));
  }
}

/**
 * Deletes what hangs off any of a user's entries: in each table, in the order
 * given, the rows whose column names one of them. Run it while the entries
 * are still there, since they are how the rows are found.
 */
export async function deleteEntryRows(
  core: DrizzleD1Database,
  userId: string,
  children: readonly (readonly [SQLiteTable, SQLiteColumn])[],
): Promise<void> {
  const entries = core
    .select({ id: outfitEntries.id })
    .from(outfitEntries)
    .where(eq(outfitEntries.userId, userId));
  for (const [table, column] of children) {
    await core.delete(table).where(inArray(column, entries));
  }
}
