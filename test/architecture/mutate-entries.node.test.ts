/**
 * **Every entry of the mutation ratchet is read one way.**
 *
 * An entry of `stryker.conf.json`'s `mutate` array is one CI shard, and most
 * join several paths with commas. `--mutate` splits on the commas. The
 * array itself does not: a bare `stryker run` takes each entry as one path
 * with commas in it, matches nothing, and measures a fraction of the scope
 * without a word (#48).
 *
 * So every command here that runs Stryker passes `--mutate`, and every path
 * in every entry, split as `--mutate` splits it, matches a file.
 * `mutation-config.test.ts` asks the other question, that every file has
 * one shard.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * Read as text: a command is shell, with no shell parser a direct dependency
 * here; `shell-commands.ts` splits it. The array is read from its JSON.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import packageJson from "../../package.json";
import strykerConfig from "../../stryker.conf.json";
import { ratchetGlob } from "./ratchet-glob";
import { commandsOf } from "./shell-commands";

/**
 * Negated paths whose file is gone. Each exempts nothing. Editing
 * `stryker.conf.json` makes every shard's stored report stale, so one goes
 * with the next change that has to touch the file. The list only shrinks.
 */
const LEFT_OVER = ["!src/routes/safety/review.tsx"];

function filesUnder(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
The paths in these entries, `!` ones included, that match no file.
*/
function deadPaths(
  entries: readonly string[],
  files: readonly string[],
): string[] {
  return entries
    .flatMap((entry) => entry.split(","))
    .filter((written) => {
      const glob = ratchetGlob(written.replace(/^!/u, ""));
      return files.every((file) => !glob.test(file));
    });
}

const RUNS_STRYKER = /\bstryker\b["',\s]+run\b/u;

/**
The commands in a piece of shell that run Stryker with no `--mutate`.
*/
function bareRuns(shell: string): string[] {
  return commandsOf(shell)
    .map(({ command }) => command.trim())
    .filter(
      (command) => RUNS_STRYKER.test(command) && !command.includes("--mutate"),
    );
}

const shell = [
  ...Object.values(packageJson.scripts),
  ...[".github/workflows", ".githooks", "scripts"]
    .flatMap((root) => filesUnder(root))
    .filter((file) => !/\.[cm]?[jt]sx?$/u.test(file))
    .map((file) => readFileSync(file, "utf8")),
];

describe("the mutate array", () => {
  it("names only paths that match a file", () => {
    const files = ["src", "e2e", "scripts", "acceptance"].flatMap((root) =>
      filesUnder(root),
    );
    expect(deadPaths(strykerConfig.mutate, files)).toEqual(LEFT_OVER);
  });

  it("is never read by a bare stryker run", () => {
    const runs = shell.flatMap((text) =>
      commandsOf(text).filter(({ command }) => RUNS_STRYKER.test(command)),
    );
    // `npm run mutate` and the Mutation workflow.
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(shell.flatMap((text) => bareRuns(text))).toEqual([]);
  });
});

describe("the scan", () => {
  it("reports one dead path among an entry's live ones", () => {
    expect(
      deadPaths(["src/a.ts,src/gone.ts,!src/b/*.ts"], ["src/a.ts"]),
    ).toEqual(["src/gone.ts", "!src/b/*.ts"]);
  });

  it.each([
    "npx stryker run",
    "      - run: npx stryker run --incremental",
    "execFileSync('npx', ['stryker', 'run'])",
  ])("reports %s", (command) => {
    expect(bareRuns(command)).toHaveLength(1);
  });

  it.each([
    'npx stryker run --incremental --mutate "$MUTATE"',
    "execFileSync('npx', ['stryker', 'run', '--mutate', scope])",
    "# npx stryker run",
    "rm -rf .stryker-tmp",
  ])("lets through %s", (command) => {
    expect(bareRuns(command)).toEqual([]);
  });
});
