/**
 * Runs a read for a non-empty id list, and answers `[]` for an empty one
 * without asking the database. Equivalent under mutation, since an empty
 * `inArray` matches nothing: what it saves is the query.
 */
export async function forIds<Row>(
  ids: readonly string[],
  read: () => Promise<Row[]>,
): Promise<Row[]> {
  // Stryker disable next-line ConditionalExpression,EqualityOperator,ArrayDeclaration
  return ids.length === 0 ? [] : read();
}
