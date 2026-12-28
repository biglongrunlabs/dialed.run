import { and, eq } from "drizzle-orm";

import type { SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import { ForbiddenError, NotFoundError } from "../errors";

/**
 * "This row, and it belongs to this user": dropping the second clause is a
 * cross-account read or write that typechecks and passes any test that uses
 * one account.
 *
 * An object rather than two positional strings: `id` and `userId` are both
 * `string`, so they could be swapped and still compile.
 */
export function ownedBy(
  table: Readonly<{ id: SQLiteColumn; userId: SQLiteColumn }>,
  row: Readonly<{ id: string; userId: string }>,
): SQL | undefined {
  return and(eq(table.id, row.id), eq(table.userId, row.userId));
}

/**
 * The owner-scoped single-row read. `undefined` rather than a throw: callers
 * differ on whether a missing row is an error.
 */
export async function selectOwnedRow<
  TTable extends SQLiteTable & { id: SQLiteColumn; userId: SQLiteColumn },
>(
  db: DrizzleD1Database,
  table: TTable,
  row: Readonly<{ id: string; userId: string }>,
): Promise<TTable["$inferSelect"] | undefined> {
  const rows = await db
    .select()
    .from(table)
    .where(ownedBy(table, row))
    .limit(1);
  return rows[0];
}

/**
 * The two guards after a read by id, in the order that keeps 404 and 403
 * separate. Takes the row already read, because each call site keeps its own
 * columns and predicate, and a helper that owned the query would have to own
 * those too. The messages are required so an error names the thing that was
 * missing.
 */
export function requireOwned<TRow extends Readonly<{ userId: string }>>(
  row: TRow | undefined,
  userId: string,
  messages: Readonly<{ missing: string; forbidden: string }>,
): TRow {
  if (row === undefined) throw new NotFoundError(messages.missing);
  return requireOwner(row, userId, messages.forbidden);
}

/**
 * The ownership half on its own, for a row the caller already knows is there:
 * `requireOwned` would need a `missing` message no input could produce.
 */
export function requireOwner<TRow extends Readonly<{ userId: string }>>(
  row: TRow,
  userId: string,
  forbidden: string,
): TRow {
  if (row.userId !== userId) throw new ForbiddenError(forbidden);
  return row;
}
