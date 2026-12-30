/**
 * Which Mutation shards a PR runs (design 259; design 478 made it this
 * short). One shard per entry of `stryker.conf.json`'s `mutate` array; a PR
 * keeps the ones its diff is known to affect, and main's nightly run keeps
 * them all.
 *
 * The changes are the PR's own diff (design 360). A shard is kept when
 * (a) a changed file is in its scope; (b) a changed test is one main's
 * report for the shard lists as covering or killing a mutant; (c) the shard
 * has a static mutant, or a report that does not know the changed test, and
 * the test imports one of its files, through any chain; (d) a changed file
 * outside every scope is imported, through any chain, by a file in its
 * scope; or (e) such a file outside `src/` is imported, through any chain,
 * by a test that (b) or (c) would keep it for. (a) and (b) are what the
 * shard's `--incremental` run re-tests; (c) is the module-load code
 * per-test coverage cannot place, and a test newer than the report. A shard
 * with no report to read is kept.
 *
 * Every shard is kept only for what is on `EVERY_SHARD`. A change the graph
 * and the reports say nothing about keeps what the rest of the diff keeps,
 * and main's nightly run measures it.
 *
 * Pure: the changed files, the import graph and the reports' coverage in,
 * the shards out. The graph is read in `graph.ts`, the coverage in
 * `coverage.ts`, and the CLI is `scripts/mutation-shards.ts`.
 */
import nodePath from "node:path";

import { reachBy, reversed } from "../lib/reach";

export interface Shard {
  /**
  The entry as `stryker.conf.json` holds it: what `--mutate` is given.
  */
  readonly mutate: string;
  /**
  The shard's job name after "Mutation score: ", and the required-check
  text a human reads. Not the glob, which runs to 900 characters.
  */
  readonly name: string;
  /**
  The name made safe for an artifact name: `stryker-incremental-<slug>`.
  */
  readonly slug: string;
}

/**
`src/lib/contracts/garments.ts,…` is "lib/contracts/garments (ts)";
`src/ui/**\/*.tsx` is "ui (tsx)". The first path names the entry.
*/
function nameOf(scope: string): string {
  const [positive = ""] = scope.split(",", 1);
  const extension = positive.slice(positive.lastIndexOf(".") + 1);
  const [head = ""] = positive.split("/**", 1);
  const base = head === positive ? head.replace(/\.[^./]+$/u, "") : head;
  return `${base.replace(/^src\//u, "")} (${extension})`;
}

function slugOf(name: string): string {
  return name
    .replaceAll(/[^A-Za-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "")
    .toLowerCase();
}

export function shardsOf(mutate: readonly string[]): Shard[] {
  return mutate.map((entry) => {
    const name = nameOf(entry);
    return { mutate: entry, name, slug: slugOf(name) };
  });
}

/**
The first character a glob does not match as itself.
*/
const GLOB_START = /[*?[\]{}()!+@\\]/u;

/**
Whether a glob matches a file. A file that does not open with what the glob
opens with, before its first special character, cannot match it, and is told
so without compiling the glob: every file a test loads is asked of every
shard.
*/
function doesGlobMatch(file: string, glob: string): boolean {
  const start = glob.search(GLOB_START);
  const opening = start === -1 ? glob : glob.slice(0, start);
  return file.startsWith(opening) && nodePath.matchesGlob(file, glob);
}

/**
Whether `file` is in the entry's scope: a positive path matches it and no
`!` path does.
*/
export function isInScope(shard: Shard, file: string): boolean {
  const paths = shard.mutate.split(",");
  const negated = paths.filter((path) => path.startsWith("!"));
  return (
    paths.some((path) => !path.startsWith("!") && doesGlobMatch(file, path)) &&
    negated.every((path) => !doesGlobMatch(file, path.slice(1)))
  );
}

/**
Each file's local imports, resolved, type-only ones left out.
*/
export type Graph = ReadonlyMap<string, readonly string[]>;

export interface Change {
  readonly path: string;
  readonly deleted: boolean;
}

/**
The status letters `git diff --name-status --no-renames` prints.
*/
const STATUS = /^[ACDMTUXB]$/u;

/**
`git diff -z --name-status --no-renames`: a status letter, a NUL, the path
as its bytes are, a NUL. Anything else throws, and the workflow then runs
every shard.
*/
export function parseNameStatus(text: string): Change[] {
  if (text === "") return [];
  if (!text.endsWith("\0")) {
    throw new Error("git diff -z output does not end in NUL");
  }
  const fields = text.slice(0, -1).split("\0");
  const changes: Change[] = [];
  for (let index = 0; index < fields.length; index += 2) {
    const status = fields[index] ?? "";
    if (!STATUS.test(status)) {
      throw new Error(`git diff -z status "${status}" is not one git prints`);
    }
    const path = fields[index + 1];
    if (path === undefined) {
      throw new Error(`git diff -z record "${status}" has no path`);
    }
    changes.push({ path, deleted: status === "D" });
  }
  return changes;
}

export type Selection =
  | { readonly kind: "all"; readonly reason: string }
  | {
      readonly kind: "some";
      /**
      Each kept shard's name, with why it was kept.
      */
      readonly kept: ReadonlyMap<string, string>;
    };

/**
What can change every shard's verdicts with no import to show for it: a
change to any of them keeps every shard (owner, 2026-12-27; design 478).

The settings: Stryker's and vitest's config, and of the workflows the one
that runs Stryker, with any local action it could call. And four that no file
imports: the compiler's options, the test Worker's bindings, the setup files
vitest runs before each test file (`SETUP`, with what they import), and the
migrations each test database is built from.

`package.json` and the lockfile are not here (design 400): a dependency that
can change a verdict moves the digest the workflow asks for main's reports
by, and then no report is found and every shard is kept for that. Nor is this
picker: it decides what runs, not any verdict.
*/
const EVERY_SHARD: readonly RegExp[] = [
  /^stryker\.conf\.json$/u,
  /^vitest[^/]*\.config[^/]*$/u,
  /^\.github\/workflows\/mutation\.yml$/u,
  /^\.github\/actions\//u,
  /^tsconfig[^/]*$/u,
  /^test\/wrangler\.test\.jsonc$/u,
  /^src\/db\/migrations\//u,
];

/**
Vitest's setup files, as its config names them.
*/
const SETUP = [
  "test/apply-migrations.ts",
  "test/dom-setup.ts",
  "test/node-setup.ts",
];

const TEST = /^test\/.*\.test\.tsx?$/u;

/**
What main's report for a shard says about its tests.
*/
export interface ShardCoverage {
  /**
  The test files whose tests cover or kill one of its mutants.
  */
  readonly tests: ReadonlySet<string>;
  /**
  Every test file the report knows: the ones its dry run ran.
  */
  readonly known: ReadonlySet<string>;
  /**
  Whether it has a static mutant: code that runs at module load, which
  per-test coverage cannot place.
  */
  readonly hasStatic: boolean;
}

/**
Each shard's name, with what main's report for it says. A shard missing
from it had no report to read.
*/
export type Coverage = ReadonlyMap<string, ShardCoverage>;

type Reason = readonly [Shard, string];

interface Context {
  readonly shards: readonly Shard[];
  readonly graph: Graph;
  readonly importers: ReadonlyMap<string, readonly string[]>;
  readonly coverage: Coverage;
  /**
  What each test asked about so far loads: a test is asked once a shard.
  */
  readonly loaded: Map<string, ReadonlySet<string>>;
}

/**
Every file reachable from `start` along `edges`, the start included.
*/
function reach(
  start: string,
  edges: ReadonlyMap<string, readonly string[]>,
): Set<string> {
  return reachBy([start], (file) => edges.get(file) ?? []);
}

/**
The setup files and what they import, through any chain. Not a file of
`src/`: every worker test's setup imports the environment, and a change to
it is asked of its importers (d) like any other.
*/
function setupFiles(graph: Graph): Set<string> {
  const loaded = reachBy(SETUP, (file) => graph.get(file) ?? []);
  return new Set([...loaded].filter((file) => !file.startsWith("src/")));
}

/**
Whether a test imports one of the shard's files, through any chain.
*/
function doesImportInto(test: string, shard: Shard, context: Context): boolean {
  const loaded = context.loaded.get(test) ?? reach(test, context.graph);
  context.loaded.set(test, loaded);
  return [...loaded].some((file) => isInScope(shard, file));
}

/**
Why a changed test keeps this shard, (b) or (c), or undefined when it does
not. A deleted test imports nothing the graph still holds, so (b) alone
answers for it.
*/
function whyTestKeeps(
  test: string,
  shard: Shard,
  context: Context,
): string | undefined {
  const report = context.coverage.get(shard.name);
  if (report === undefined) return undefined;
  if (report.tests.has(test)) return "covers its mutants";
  if (report.known.has(test) && !report.hasStatic) return undefined;
  if (!doesImportInto(test, shard, context)) return undefined;
  return report.hasStatic
    ? "imports its files, and it has a static mutant"
    : "imports its files, and its report does not know it";
}

/**
The shards a changed test keeps. `who` is the test, as the reason names it.
*/
function testReasons(test: string, who: string, context: Context): Reason[] {
  return context.shards.flatMap((shard): Reason[] => {
    const why = whyTestKeeps(test, shard, context);
    return why === undefined ? [] : [[shard, `${who} ${why}`]];
  });
}

/**
The shards whose scope holds this file, each with the reason it is kept.
*/
function ownersOf(
  shards: readonly Shard[],
  file: string,
  why: string,
): Reason[] {
  return shards
    .filter((shard) => isInScope(shard, file))
    .map((shard): Reason => [shard, why]);
}

/**
(d) and (e): the shards of the scope files and the tests that import a
changed file, through any chain, code or data. The tests are not asked for a
file of `src/` that no shard mutates (a route, the schema): most of them load
it, and asking would keep nearly every shard for each change.
*/
function importedBy(path: string, context: Context): Reason[] {
  const doesAskTests = !path.startsWith("src/");
  return [...reach(path, context.importers)].flatMap((file) =>
    doesAskTests && TEST.test(file)
      ? testReasons(file, `${file}, which imports ${path},`, context)
      : ownersOf(context.shards, file, `${file} imports ${path}`),
  );
}

function reasonsFor({ path }: Change, context: Context): Reason[] {
  if (TEST.test(path)) return testReasons(path, path, context);
  const owners = ownersOf(context.shards, path, `${path} changed`);
  return owners.length > 0 ? owners : importedBy(path, context);
}

export function selectShards(
  shards: readonly Shard[],
  changes: readonly Change[],
  graph: Graph,
  coverage: Coverage,
): Selection {
  const setup = setupFiles(graph);
  const everyone = changes.find(
    ({ path }) =>
      setup.has(path) || EVERY_SHARD.some((pattern) => pattern.test(path)),
  );
  if (everyone !== undefined) {
    return {
      kind: "all",
      reason: `${everyone.path} can change every shard's verdicts`,
    };
  }
  const context: Context = {
    shards,
    graph,
    importers: reversed(graph),
    coverage,
    loaded: new Map(),
  };
  const kept = new Map<string, string>();
  for (const shard of shards) {
    if (!coverage.has(shard.name)) kept.set(shard.name, "no report to read");
  }
  for (const change of changes) {
    for (const [shard, why] of reasonsFor(change, context)) {
      if (!kept.has(shard.name)) kept.set(shard.name, why);
    }
  }
  return { kind: "some", kept };
}

export function keptShards(
  shards: readonly Shard[],
  selection: Selection,
): Shard[] {
  return selection.kind === "all"
    ? [...shards]
    : shards.filter((shard) => selection.kept.has(shard.name));
}
