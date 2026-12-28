import { MIN_RUNNERS } from "../../../lib/contracts";
import type { CohortCell } from "../contract";

/**
 * The cells the scorer may read: those counted from at least `MIN_RUNNERS`,
 * both in the band and class and among those who wore the group (D-108). A cell
 * short on either gives no figure at all.
 *
 * The producer should never send one below the floor. The scorer drops it
 * anyway, because this is a privacy rule and one bug must not break it.
 */
export function cellsAboveFloor(cells: readonly CohortCell[]): CohortCell[] {
  return cells.filter(
    (cell) =>
      cell.bandRunners >= MIN_RUNNERS && cell.groupRunners >= MIN_RUNNERS,
  );
}
