import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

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
