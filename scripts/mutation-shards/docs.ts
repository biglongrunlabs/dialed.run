/**
 * Whether a PR changes only docs that nothing imports, so it runs no
 * Mutation shard (design 360). Asked of the PR's own diff before the
 * selector, so a shard with no report to read does not run for a doc.
 *
 * A doc changes a mutant's result only if something reads it, and an import
 * is the reading the graph shows (`?raw` included). A test that opens a doc
 * by its name is not seen: main's run is the backstop for it (design 478).
 *
 * Pure: the changes and the graph in, the answer out.
 */
import type { Change, Graph } from "./select";

/**
`docs/**`, and a `*.md` outside `src/` and `test/`. Not `design/`, the
archive: tests read its tokens and boards.
*/
const DOC = /^(?:docs\/|(?!src\/|test\/|design\/)[^"]*\.md$)/u;

export function isDocsOnly(changes: readonly Change[], graph: Graph): boolean {
  if (changes.length === 0) return false;
  const imported = new Set([...graph].flatMap(([, files]) => files));
  return changes.every(({ path }) => DOC.test(path) && !imported.has(path));
}
