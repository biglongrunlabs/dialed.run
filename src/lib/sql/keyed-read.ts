import { and, inArray, lt } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { nowSeconds } from "../now";

/**
 * Wider than `DrizzleD1Database`'s default, so both handle types in the repo
 * fit: `ReturnType<typeof coreDb>` is `Record<string, never>`, and
 * `ReturnType<typeof drizzle>` is `Record<string, unknown>`.
 */
type Handle = DrizzleD1Database<Record<string, unknown>>;
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

/**
 * One column of the rows that match.
 *
 * **The column is an argument on purpose**, so a caller can name the one its
 * covering index carries and SQLite answers from the index without touching
 * the row. A helper that chose the column itself could lose that with no test
 * to say so.
 */
export async function columnWhere<TColumn extends SQLiteColumn>(
  database: Handle,
  table: SQLiteTable,
  column: TColumn,
  where: SQL | undefined,
): Promise<TColumn["_"]["data"][]> {
  const rows = await columnQuery(database, table, column, where);
  return rows.map((row) => row.value);
}

/**
 * `columnWhere`'s query, unsent: rows of `{ value }`. For a caller that
 * puts the read in a `db.batch()` beside others, as the auth gate does
 * with the runner's stored D1 bookmark (design 143), so it costs no round
 * trip of its own.
 */
export function columnQuery<TColumn extends SQLiteColumn>(
  database: Handle,
  table: SQLiteTable,
  column: TColumn,
  where: SQL | undefined,
) {
  return database.select({ value: column }).from(table).where(where);
}

/**
 * Whether any row matches. `LIMIT 1`, so it stops at the first, where
 * `columnWhere(…).length > 0` would read every match.
 */
export async function hasRowWhere(
  database: Handle,
  table: SQLiteTable,
  column: SQLiteColumn,
  where: SQL | undefined,
): Promise<boolean> {
  const rows = await database
    .select({ value: column })
    .from(table)
    .where(where)
    .limit(1);
  return rows.length > 0;
}

/**
 * The first matching row's value for `column`, or `undefined` when nothing
 * matches: the read law 8b's idempotency check makes. The column is the
 * caller's, for `columnWhere`'s reason.
 */
export async function firstColumnWhere<TColumn extends SQLiteColumn>(
  database: Handle,
  table: SQLiteTable,
  column: TColumn,
  where: SQL | undefined,
): Promise<TColumn["_"]["data"] | undefined> {
  const [row] = await database
    .select({ value: column })
    .from(table)
    .where(where)
    .limit(1);
  return row?.value;
}

/**
 * The first matching row, whole, or `undefined`. For a lookup by key whose
 * caller needs every column, where no covering index would help.
 */
export async function firstRowWhere<TTable extends SQLiteTable>(
  database: Handle,
  table: TTable,
  where: SQL | undefined,
): Promise<TTable["$inferSelect"] | undefined> {
  const [row] = await database.select().from(table).where(where).limit(1);
  return row;
}

/**
 * Which of these ids are in this table, subject to a further predicate.
 *
 * **The `inArray` is built here, not left to the caller's `where`**: a caller
 * that forgot it would get every row in the table, and a test that only looks
 * for the expected ids would still pass.
 *
 * No short-circuit for no candidates: an empty `inArray` matches nothing, so
 * the answer is the same and no test could observe the guard.
 */
export async function columnSetAmong<TColumn extends SQLiteColumn>(
  database: Handle,
  table: SQLiteTable,
  column: TColumn,
  membershipColumn: SQLiteColumn,
  candidateIds: readonly string[],
  extraWhere: SQL,
): Promise<Set<TColumn["_"]["data"]>> {
  const matches = await columnWhere(
    database,
    table,
    column,
    and(inArray(membershipColumn, [...candidateIds]), extraWhere),
  );
  return new Set(matches);
}

/**
 * Rows that have sat `pending` past a grace window, by id: the reconciliation
 * query (law 8c), for any table that carries the marker.
 *
 * The marker is a predicate rather than a status column because `products`
 * reads it through the partial index `products_extraction_pending`, which the
 * planner matches only against the index's own literal (`extractionPending`).
 * `order` is which hundred a firing takes when more are waiting.
 */
export async function stalledPending<TId extends SQLiteColumn>(
  database: Handle,
  marker: Readonly<{
    table: SQLiteTable;
    id: TId;
    pending: SQL;
    createdAt: SQLiteColumn;
    order: SQL | SQLiteColumn;
  }>,
  graceSeconds: number,
): Promise<{ id: TId["_"]["data"] }[]> {
  const staleBefore = nowSeconds() - graceSeconds;
  const rows = await database
    .select({ value: marker.id })
    .from(marker.table)
    .where(and(marker.pending, lt(marker.createdAt, staleBefore)))
    .orderBy(marker.order)
    .limit(100);
  return rows.map((row) => ({ id: row.value }));
}
