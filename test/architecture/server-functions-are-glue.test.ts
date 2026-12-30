import { describe, expect, it } from "vitest";

import strykerParsed from "../../stryker.conf.json";
import { isExcluded, isRoute, negations, ratchetGlob } from "./ratchet-glob";
import { repoPath } from "./source-text";

/**
 * A module file that imports `@tanstack/react-start` cannot be mutation
 * tested, so it must not be worth testing.
 *
 * A test that imports one fails outright — `createServerFn` and
 * `getRequestHeaders` pull in TanStack Start's virtual entries, which only
 * the dev/build pipeline provides — so those files sit outside
 * `stryker.conf.json`'s `mutate` globs, named by a `!` negation (R-41). An
 * exclusion like that is only honest while the excluded file holds nothing
 * worth an assertion: the moment a decision moves into one, it is a
 * decision no gate can see.
 *
 * So it is checked from both ends. `server-functions-are-glue.node.test.ts`
 * reads each excluded file and holds it to imports, wiring and delegation.
 * This half, in Workers, asks which files cannot be imported, and holds the
 * config's exclusions to exactly those, so neither list can drift from the
 * other and none escapes the reading.
 */

/**
 * Every file that might be one. Whether one can be imported is the real question
 * — a regex over import specifiers gets the direct cases and misses the
 * transitive ones, and `auth/index.ts` is exactly that: it holds no
 * TanStack import of its own and re-exports `require-user`, which does.
 */
const loaders: Record<string, () => Promise<unknown>> = import.meta.glob([
  "../../src/modules/**/*.{ts,tsx}",
  "../../src/routes/**/*.tsx",
  "../../src/routeTree.gen.ts",
]);

/**
Every module file a test cannot import, asked by importing it.
*/
async function findUntestable(): Promise<string[]> {
  const failures: string[] = [];
  for (const [globPath, load] of Object.entries(loaders)) {
    try {
      await load();
    } catch {
      failures.push(repoPath(globPath));
    }
  }
  return failures;
}

/**
Every route, in the order Vite's glob hands them over — deterministic, and
nothing here depends on it being alphabetical.
*/
const routeFiles: string[] = Object.keys(loaders)
  .map((globPath) => repoPath(globPath))
  .filter((path) => isRoute(path));

/**
 * Every route file, and every module file a test cannot import.
 *
 * The two are in the same set for the same reason — nothing can mutate
 * them, so nothing may hide in them — but they get there differently. A
 * module file earns its place by failing to import. **A route is in by
 * definition**: `createFileRoute` and the generated tree mean even the
 * three that happen to import cleanly hold nothing but route
 * registration, `<head>` metadata and wiring, and their mutants are
 * unreachable without instantiating the real router. Excluding only the
 * unimportable ones would have left those three inside the gate with 54
 * mutants no test could ever kill.
 */
const untestable: string[] = [
  ...new Set([...(await findUntestable()), ...routeFiles]),
];

/**
 * The files a negation names. Every file this test can see is under
 * `src/modules` or a route; a negation outside them (`src/db/schema-*.ts`,
 * `e2e/support/*`) is an exact path and names itself.
 */
function namedBy(negation: string): string[] {
  return negation.includes("*")
    ? Object.keys(loaders)
        .map((globPath) => repoPath(globPath))
        .filter((path) => ratchetGlob(negation).test(path))
    : [negation];
}

/**
The positive globs — every `mutate` entry that is not a `!` exclusion.
*/
const positives = strykerParsed.mutate
  .flatMap((entry) => entry.split(","))
  .map((entry) => entry.trim())
  .filter((entry) => entry !== "" && !entry.startsWith("!"));

/**
Does any positive glob in the ratchet cover this path?
*/
function isInTheRatchet(path: string): boolean {
  return positives.some((glob) => ratchetGlob(glob).test(path));
}

/**
Each of `paths` the ratchet covers and no exclusion takes out.
*/
function stillRatcheted(
  paths: readonly string[],
  isLeftOut: (path: string) => boolean,
): string[] {
  return paths.filter((path) => isInTheRatchet(path) && !isLeftOut(path));
}

describe("the mutate exclusions and the untestable files are the same set", () => {
  it("finds some", () => {
    // A detector that matches nothing passes every assertion below it.
    expect(untestable.length).toBeGreaterThan(0);
  });

  it("excludes every untestable file, so the glue rule reads each one", () => {
    expect(untestable.filter((path) => !isExcluded(path))).toStrictEqual([]);
  });

  it("excludes nothing that could have been tested", () => {
    // The direction that matters most: an exclusion without a cause is a
    // file quietly opted out of the gate. A route qualifies by being a
    // route; anything else has to have failed to import.
    //
    // **A third cause, and it is about the analyzer rather than the
    // ratchet.** A negation does two jobs: it carves a file out of the
    // glob beside it, and — because the commit-gate analyzer appends every
    // `!` in this array to its own `--mutate` — it exempts that file from
    // the gate. For a file the ratchet covers, the second job is the
    // hazard the `//lib` note warns about. For one no positive glob has
    // ever covered, there is no coverage to lose and the second job is the
    // entire point: `src/db/schema-*.ts` are a forbidden zone under the
    // schema protocol, so a diff that touches them cannot be answered by
    // hand-editing them, and asserting a drizzle column name is not a test
    // anyone should write.
    //
    // Checked rather than allowed: the day one of those files joins a
    // positive glob, it stops qualifying here and this fails, instead of
    // hollowing out the scope it just entered.
    const excluded = negations.flatMap((negation) => namedBy(negation));
    for (const path of excluded) {
      if (!isInTheRatchet(path)) continue;
      expect(untestable, `${path} is excluded for no reason`).toContain(path);
    }
  });

  it("finds the ratchet's own files, so the escape above cannot swallow everything", () => {
    // `isInTheRatchet` returning false for everything would turn the loop
    // above into a no-op and every exclusion would pass unexamined.
    expect(isInTheRatchet("src/lib/contracts.ts")).toBe(true);
    expect(isInTheRatchet("src/modules/closet/service.ts")).toBe(true);
    expect(isInTheRatchet("src/ui/Marks.tsx")).toBe(true);
    expect(
      isInTheRatchet("src/modules/onboarding/components/NamePieces.tsx"),
    ).toBe(true);

    // And the files the escape is for really are outside it.
    expect(isInTheRatchet("src/db/schema-core.ts")).toBe(false);
    expect(isInTheRatchet("src/db/schema-auth.ts")).toBe(false);
    expect(isInTheRatchet("src/db/schema-weather.ts")).toBe(false);
  });

  it("excludes every route, since none of them can be mutated", () => {
    // All of them, not only the ones that fail to import — see `isRoute`.
    for (const path of routeFiles) {
      expect(isExcluded(path), `${path} is a route and not excluded`).toBe(
        true,
      );
    }
  });

  it("excludes every untestable file inside a ratcheted scope", () => {
    // Anything untestable that a scope entry covers has to be named by a
    // negation, or the shard fails on mutants nothing can kill.
    expect(stillRatcheted(untestable, isExcluded)).toStrictEqual([]);
  });

  it("asks that of every module, however its entry is written", () => {
    // Some entries take a module whole; account's, ops' and runs' name its
    // folders and files one by one.
    const covered = [
      "src/modules/feed/functions.ts",
      "src/modules/account/ops/quiet.ts",
      "src/modules/ops/outbox/quiet.ts",
      "src/modules/runs/writes/quiet.ts",
    ];
    expect(stillRatcheted(covered, () => false)).toStrictEqual(covered);
    expect(stillRatcheted(covered, () => true)).toStrictEqual([]);
  });

  it("names one route per route negation, so a glob there excludes no more than a path would", () => {
    // `*$handle*` is a glob only to dodge guardrails-core#168. Matching two
    // routes would not cost coverage (every route is excluded anyway), but
    // it would make the next negation read as a pattern to copy.
    const named = Object.fromEntries(
      negations
        .filter((negation) => negation.startsWith("src/routes/"))
        .map((negation) => [negation, namedBy(negation).length]),
    );
    expect(named).toStrictEqual(
      Object.fromEntries(Object.keys(named).map((negation) => [negation, 1])),
    );
    expect(namedBy("src/routes/*$handle*.tsx")).toStrictEqual([
      "src/routes/@{$handle}.tsx",
    ]);
  });

  it("writes every negation with only the glob syntax guardrails-core models", () => {
    // `negationMatcher` models `*` and `**`; for anything else it returns a
    // matcher that matches every file, which empties the gate's file list,
    // deletes the incremental cache and skips the CI seed, all silently.
    const unmodelled = negations.filter((negation) =>
      /[{}[\]()?+:!@]/u.test(negation),
    );
    expect(unmodelled).toStrictEqual([]);
  });
});
