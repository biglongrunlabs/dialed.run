import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

/**
 * A column value that clears a nullable column, for `unicorn/no-null`.
 *
 * **On an UPDATE, `undefined` and NULL differ**: drizzle drops an `undefined`
 * set-value, so a column meant to be cleared silently keeps its old value. On
 * an INSERT an omitted nullable column is stored as NULL either way, so pass
 * the `undefined` through there.
 */
export function orSqlNull<T>(value: T | undefined): T | SQL {
  return value ?? sql`NULL`;
}
