import { useState } from "react";

/**
 * Rows the viewer has already acted on, and the list with them gone.
 *
 * A row is settled once its action has landed, so it is gone before the
 * page's next read says so.
 *
 * **`idOf` names what was acted on, not only the row.** A settled id stays
 * hidden for as long as the page is open, so where one row can come back
 * for a second decision (a Review row new reports open again), its id
 * carries the opening, and the row is listed again.
 */
export function useSettled<T>(
  rows: readonly T[],
  idOf: (row: T) => string,
): { remaining: readonly T[]; settle: (id: string) => void } {
  const [settled, setSettled] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  return {
    remaining: rows.filter((row) => !settled.has(idOf(row))),
    settle: (id) => {
      setSettled((ids) => new Set(ids).add(id));
    },
  };
}
