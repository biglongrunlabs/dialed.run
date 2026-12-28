/**
 * Split a list into runs of at most `size`, in order.
 *
 * Pulled out of `feed/conditions/conditions.ts`, where the same index loop carried
 * three `Stryker disable` directives — the mutants were unkillable *there*
 * because chunking only changes what a query **scans**, and the answer is
 * assembled by matching keys afterwards. Scanned rows are what D1 bills,
 * so the chunking is load-bearing even though no assertion about the
 * result can see it.
 *
 * Here the same mutants are ordinary: a wrong step, a wrong slice or a
 * wrong bound changes the chunks themselves, and a test can just look at
 * them. Moving the code was cheaper than proving three equivalences, and
 * it leaves the caller saying what it means.
 *
 * Each chunk starts at an index of `items` itself, rather than being
 * counted out by an index loop or a computed length. The loop's `+=`
 * mutated to `-=` never ends and allocates a chunk every turn, and
 * `Math.ceil(length / size)` mutated to `length * size` asks
 * `readInChunks` for thousands of reads; either can hold a mutation run
 * until Stryker's ten-minute timeout and take a CI runner's memory with
 * it. Here no mutant can make more chunks than there are items.
 */
export function chunked<TItem>(
  items: readonly TItem[],
  size: number,
): TItem[][] {
  return items.flatMap((_, index) =>
    index % size === 0 ? [items.slice(index, index + size)] : [],
  );
}

/**
 * How many ids one `IN (…)` list may carry. D1 refuses a statement with more
 * than 100 bound parameters, and the whole query fails. 80 leaves room for
 * the statement's other operands.
 */
export const IN_LIST_CHUNK = 80;

/**
 * Runs `read` once per chunk of `ids` and joins the rows in chunk order, so
 * an `inArray(column, chunk)` stays under D1's parameter cap. Pass a smaller
 * `size` for a read that binds more than one parameter an id.
 */
export async function readInChunks<TId, TRow>(
  ids: readonly TId[],
  read: (chunk: TId[]) => Promise<TRow[]>,
  size = IN_LIST_CHUNK,
): Promise<TRow[]> {
  const pages = await Promise.all(
    chunked(ids, size).map(async (chunk) => read(chunk)),
  );
  return pages.flat();
}
