/**
 * The cohort a request carries: none, because no table or rollup produces the
 * cells yet (design 194, "Cohort rollup"). Every Call is answered from the
 * runner's own runs and the estimates.
 */
import type { CohortCell } from "../contract";

export const NO_COHORT: readonly CohortCell[] = [];
