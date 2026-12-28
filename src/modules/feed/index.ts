/**
 * The feed module's door, kept narrow: only the run deletes. Other modules
 * read feed through its sub-modules' own doors, such as `consensus`,
 * `conditions` and `ops`.
 *
 * Server functions stay in `./functions`, which routes import directly, so
 * this door loads in the workers test pool.
 */

// Task 128 · SAF-3: the delete primitives account deletion (126 · ACC-9)
// and run deletion call, rather than writing a second delete.
export { deleteRun, deleteRuns, deleteRunsThrough } from "./entries";
