/**
 * **One script lists main's CI runs.**
 *
 * `scripts/main-mutation-runs.sh` answers "which runs are main's": it
 * lists the branch's runs and keeps only a run whose commit is in the
 * history of the ref it is given. Every reader of main's runs (the local
 * seed, a PR's shards) takes them from it. A workflow step or a script
 * that lists the branch's runs itself restates the question without the
 * script's filter, and the two answers can differ.
 *
 * So under `.github/workflows/` and `scripts/`, nothing else may list
 * main's runs: not `gh run list` (or `ls`) with the branch set to main in
 * any spelling, across line continuations; not `gh api …/runs` with
 * `branch=main`; not either call written as an argument array in a script.
 * Listing another set (a head's runs by `head_sha`, one run's jobs) is a
 * different question and is not counted.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * A script's arrays are parsed. A command is read as text: it is shell, in a
 * step or a script, with no shell parser a direct dependency here;
 * `shell-commands.ts` splits it into words.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { parse, pickNodes } from "../../scripts/diagrams/syntax";
import { commandsOf, ghCommandsIn } from "./shell-commands";
import { itemsOf } from "./source-tree";

const LISTER = "scripts/main-mutation-runs.sh";
const ROOTS = [".github/workflows", "scripts"];

const BRANCH_FLAGS = new Set(["--branch", "-b"]);
const BRANCH_IS_MAIN = new Set(["--branch=main", "-b=main", "-bmain"]);

const LIST_VERBS = new Set(["list", "ls"]);
const RUNS_PATH = /\/runs\b/u;
const BRANCH_MAIN_FIELD = /\bbranch=main(?![\w.-])/u;
const SCRIPT_FILE = /\.[cm]?[jt]s$/u;

/**
Do these arguments set the branch to main?
*/
function hasBranchMain(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      BRANCH_IS_MAIN.has(word) ||
      (BRANCH_FLAGS.has(word) && words[index + 1] === "main"),
  );
}

/**
`run list` (or `ls`) with the branch set to main.
*/
function isRunListOfMain(words: readonly string[]): boolean {
  const [noun, verb = "", ...flags] = words;
  return noun === "run" && LIST_VERBS.has(verb) && hasBranchMain(flags);
}

/**
`gh api` on a runs path, filtered to branch main.
*/
function isRunsApiOfMain([noun, ...rest]: readonly string[]): boolean {
  return (
    noun === "api" &&
    rest.some((word) => RUNS_PATH.test(word)) &&
    rest.some((word) => BRANCH_MAIN_FIELD.test(word))
  );
}

/**
Each array a script writes, parsed.
*/
function arraysIn(file: ts.SourceFile): ts.ArrayLiteralExpression[] {
  return pickNodes(file, (node) =>
    ts.isArrayLiteralExpression(node) ? node : undefined,
  );
}

/**
The lines of each argument array in a script that lists main's runs.
*/
function arrayCallsIn(file: ts.SourceFile): number[] {
  return arraysIn(file)
    .filter((array) => {
      const items = itemsOf(array);
      // From `run` or `api` on, so flags written before it do not hide the
      // call.
      const from = items.findIndex((item) => item === "run" || item === "api");
      const words = items.slice(Math.max(from, 0));
      return isRunListOfMain(words) || isRunsApiOfMain(words);
    })
    .map(
      (array) => file.getLineAndCharacterOfPosition(array.getStart()).line + 1,
    );
}

/**
The 1-based lines in a file's text where it lists main's runs.
*/
function listingsIn(file: string, text: string): number[] {
  const commands = commandsOf(text)
    .filter(({ command }) =>
      ghCommandsIn(command).some(
        (words) => isRunListOfMain(words) || isRunsApiOfMain(words),
      ),
    )
    .map(({ line }) => line);
  return SCRIPT_FILE.test(file)
    ? [...commands, ...arrayCallsIn(parse(file, text))]
    : commands;
}

const FILES = ROOTS.flatMap((root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name)),
);

describe("main's CI runs", () => {
  it("are listed only by scripts/main-mutation-runs.sh", () => {
    const listings = FILES.flatMap((file) =>
      listingsIn(file, readFileSync(file, "utf8")).map(
        (line) => `${file}:${String(line)}`,
      ),
    );
    // The lister is in the scan and is seen listing, so an empty answer
    // elsewhere is not an empty scan.
    expect(listings.filter((hit) => hit.startsWith(`${LISTER}:`))).toHaveLength(
      1,
    );
    expect(listings.filter((hit) => !hit.startsWith(`${LISTER}:`))).toEqual([]);
  });

  it.each([
    "gh run list --branch main --limit 5",
    "gh run list --workflow mutation.yml --branch=main",
    "runs=$(gh run ls -b main --json databaseId)",
    "gh run list -bmain",
    "gh run list -b=main",
    'gh run list --limit 5 --branch "main" | head -1',
    "gh -R owner/repo run list --branch main",
    "gh --repo=owner/repo run list --event push -b 'main'",
    'gh api "repos/$REPO/actions/workflows/mutation.yml/runs?branch=main&per_page=5"',
    'gh api -X GET "repos/$REPO/actions/runs" -f branch=main',
  ])("counts %s", (command) => {
    expect(listingsIn("step.yml", command)).toEqual([1]);
  });

  it("reads a command across its line continuations", () => {
    const step = [
      "set -eu",
      "gh run list --workflow mutation.yml \\",
      "  --event push \\",
      "  --branch main",
      "echo done",
    ].join("\n");
    expect(listingsIn("step.sh", step)).toEqual([2]);
  });

  it("counts an argument array in a script", () => {
    const script = [
      "const limit = 5;",
      'spawnSync("gh", ["run", "list", "--branch", "main", "--json", "databaseId"]);',
    ].join("\n");
    expect(listingsIn("scripts/report.ts", script)).toEqual([2]);
    expect(
      listingsIn(
        "scripts/report.mjs",
        'execFileSync("gh", ["--repo", repo, "run", "ls", "-b", "main"]);',
      ),
    ).toEqual([1]);
    // A workflow file has no argument arrays to read.
    expect(listingsIn("report.yml", script)).toEqual([]);
  });

  it.each([
    'gh(["run", "list", ...["--branch", "main"]]);',
    'gh(["run", "list", "--json", fields[0], "--branch", "main"]);',
    'gh(["run", "list", "--jq", ".[0].id, .[1].id", "--branch", "main"]);',
    'gh([\n  // the newest [first], of main\n  "run", "list", "--branch", "main"]);',
    'gh(["run", "list", "--branch", "main" as const]);',
    'gh(["api", "repos/o/r/actions/runs?branch=main&per_page=5"]);',
    'gh(["api", "-X", "GET", `repos/${repo}/actions/runs`, "-f", "branch=main"]);',
  ])("counts the array in %s", (script) => {
    expect(listingsIn("scripts/report.ts", script)).toEqual([1]);
  });

  it("reads the arrays of the scripts there are", () => {
    const scripts = FILES.filter((file) => SCRIPT_FILE.test(file));
    const arrays = scripts.flatMap((file) =>
      arraysIn(parse(file, readFileSync(file, "utf8"))),
    );
    expect(arrays.length).toBeGreaterThan(100);
  });

  it.each([
    "# gh run list --branch main",
    "gh run list --branch mainline",
    "gh run list --branch release",
    "gh run list --limit 5 | grep -- '--branch main'",
    "gh run list; git switch -b main",
    'gh run view "$run" --json jobs',
    "gh run download --name main",
    'gh api "repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$HEAD_SHA&per_page=100"',
    'gh api "repos/$REPO/actions/runs?branch=mainline"',
    'gh api "repos/$REPO/pulls?base=main"',
    'spawnSync("gh", ["run", "list", "--branch", "release"]);',
    '// spawnSync("gh", ["run", "list", "--branch", "main"]);',
    'gh(["api", "repos/o/r/actions/runs?branch=mainline"]);',
  ])("does not count %s", (command) => {
    expect(listingsIn("scripts/step.ts", command)).toEqual([]);
  });
});
