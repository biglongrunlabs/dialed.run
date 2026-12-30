import strykerParsed from "../../stryker.conf.json";

/**
 * A `stryker.conf.json` `mutate` glob as a regular expression. `**` spans
 * directories and `*` stops at one, which is the whole of the glob syntax
 * that array uses.
 *
 * Shared by the two tests that read the ratchet — `server-functions-are-glue`
 * asks whether any positive glob covers a path, `mutation-config` asks that
 * exactly one entry covers each `src/lib` file — so they cannot disagree
 * about what a glob means. The exclusions and the routes are here for the
 * glue test's two halves.
 */
export function ratchetGlob(glob: string): RegExp {
  // One pass, so `**/` is decided before `*` can claim its stars — two
  // passes would turn it into a pair of single-segment wildcards and
  // stop `src/modules/**/*.tsx` covering anything nested.
  const pattern = glob.replaceAll(/\*\*\/|\*|[.+?^${}()|[\]\\]/gu, (token) => {
    if (token === "**/") return "(?:.*/)?";
    if (token === "*") return "[^/]*";
    return `\\${token}`;
  });
  return new RegExp(`^${pattern}$`, "u");
}

/**
 * The `!` entries in `stryker.conf.json`'s `mutate` array, which is where a
 * file is actually excluded, each as written (without its `!`).
 *
 * Read from the `mutate` entries, not the raw file: scanning the text meant
 * a *comment* mentioning `!some/path.ts` read as a real exclusion — which
 * happened the moment one explained why negations are the wrong way to
 * split a scope.
 *
 * A negation is a glob, and is matched as one. Most are exact paths, but
 * `src/routes/@{$handle}.tsx` (a prefixed param, task 129) cannot be
 * written exactly without a `{`, `}` or `@`, and guardrails-core treats a
 * negation holding any of those as matching every file
 * (agentic-guardrails-scaffolding#168), which ran every push gate cold. So
 * it is `src/routes/*$handle*.tsx`, and the checks below ask what each
 * negation matches rather than comparing strings.
 */
export const negations: string[] = strykerParsed.mutate
  .flatMap((entry) => entry.split(","))
  .map((entry) => entry.trim())
  .filter((entry) => entry.startsWith("!"))
  .map((entry) => entry.slice(1));

/**
Is this path excluded by some negation?
*/
export function isExcluded(path: string): boolean {
  return negations.some((glob) => ratchetGlob(glob).test(path));
}

/**
Is this path a route? A route is never mutated (`server-functions-are-glue`).
*/
export function isRoute(path: string): boolean {
  // `routeTree.gen.ts` counts, and for the same reason the routes do: it
  // is route registration and nothing else, nobody writes it, and its
  // mutants need the real generated router to reach. It is not under
  // `src/routes/` only because the generator puts it a level up.
  return path.startsWith("src/routes/") || path === "src/routeTree.gen.ts";
}
