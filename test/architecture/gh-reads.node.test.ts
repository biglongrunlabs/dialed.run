/**
 * **Every read of GitHub's API in CI says what its failure means.**
 *
 * Under `set -e` a `gh` call that fails ends its step. For most reads that
 * is right: a job that decides whether a PR may merge must not decide
 * without the answer. For a best-effort one it is a bug: one HTTP 502 while
 * looking for a report to start from failed a whole mutation shard (#968),
 * where running without the report was the answer all along.
 *
 * Nothing in the shell says which kind a read is, so it is said here. A
 * `falls back` read names the test that fails that call and holds what the
 * script does instead. A `stops` read says why nothing can go on without
 * it. A new read is unlisted, and fails this until someone decides.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * Read as text: the subject is shell, some of it inside YAML, with no parser
 * for either a direct dependency here; `shell-commands.ts` splits it into
 * words.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { commandsOf, ghCommandsIn } from "./shell-commands";

type OnFailure =
  | { readonly fallsBack: string; readonly test: string }
  | { readonly stops: string };

const DUE = "test/scripts/main-mutation-due.node.test.ts";
const SEED = "test/scripts/mutation-seed.node.test.ts";
const LOCAL = "a person runs it, and sees the error";
const MERGE_ANSWER = "the job answers whether a PR may merge";

const READS: Readonly<Record<string, OnFailure>> = {
  "ci.yml: api repos/$REPO/actions/workflows/mutation.yml/runs": {
    stops: "without the list it cannot tell which Mutation run to cancel",
  },
  "ci.yml: api repos/$REPO/actions/runs/$run": {
    stops: "a run it could not cancel must not pass for one that finished",
  },
  "dependabot-pr.yml: api repos/$REPO/compare/$CLASSIFIED_SHA...$1": {
    stops: "an unread comparison must not arm auto-merge",
  },
  "dependabot-pr.yml: api repos/$REPO/pulls/$PR_NUMBER": {
    stops: "auto-merge is armed on the exact head this reads",
  },
  "dependabot-pr.yml: pr view": {
    stops: "a PR that may still merge itself must not pass for one that won't",
  },
  "mutation.yml: api repos/$REPO/pulls/$PR_NUMBER": { stops: MERGE_ANSWER },
  "mutation.yml: api repos/$REPO/actions/workflows/dependabot-pr.yml/runs": {
    stops: MERGE_ANSWER,
  },
  "mutation.yml: api repos/$REPO/actions/runs/$run/jobs": {
    stops: MERGE_ANSWER,
  },
  "oss-list-commit.yml: api repos/$REPO/pulls": {
    stops: "it pushes only to a PR it has checked is Dependabot's",
  },
  "oss-list-commit.yml: api users/$bot": {
    stops: "the commit it pushes needs the App's own address",
  },
  "protected-paths.yml: api repos/$REPO/pulls/$PR_NUMBER": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/pulls/$PR_NUMBER/files": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/contents/$1": { stops: MERGE_ANSWER },
  "protected-paths.yml: api repos/$REPO/git/ref/heads/$BASE_REF": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/compare/$base_tip...$HEAD_SHA": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/issues/$PR_NUMBER/labels": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/issues/$PR_NUMBER/events": {
    stops: MERGE_ANSWER,
  },
  "protected-paths.yml: api repos/$REPO/actions/workflows/ci.yml/runs": {
    stops: MERGE_ANSWER,
  },
  "deploy-needed.sh: api repos/$GITHUB_REPOSITORY/actions/runs/$run": {
    fallsBack: "test/scripts/deploy-needed.node.test.ts",
    test: "deploys when the run's commit cannot be read",
  },
  "diagram-audit.sh: issue list": { stops: LOCAL },
  "diagram-audit.sh: pr list": { stops: LOCAL },
  "fetch-mutation-seed.sh: run download": {
    fallsBack: SEED,
    test: "leave the local seed failing, and counting them, when none has a report",
  },
  "main-mutation-due.sh: api repos/$GH_REPO/actions/runs/$id/artifacts": {
    fallsBack: DUE,
    test: "when GitHub would not hand over %s",
  },
  "main-mutation-due.sh: api repos/$GH_REPO/actions/runs/$run": {
    fallsBack: DUE,
    test: "when GitHub would not hand over %s",
  },
  "main-mutation-due.sh: run download": {
    fallsBack: DUE,
    test: "when GitHub would not hand over %s",
  },
  "main-mutation-reports.sh: run download": {
    fallsBack: SEED,
    test: "passes over a run whose report the API would not hand over",
  },
  "main-mutation-runs.sh: run list": {
    stops: "an empty list would read as no runs; each caller falls back",
  },
  "mutation-main-alert.sh: issue list": {
    stops: "without it the script would open a second alert",
  },
  "mutation-main-alert.sh: issue view": {
    stops: "without it the script would report a run twice",
  },
  "mutation-main-alert.sh: repo view": {
    stops: "it names the repository to write to; CI sets GH_REPO instead",
  },
  "mutation-main-alert.sh: run view": {
    fallsBack: "test/scripts/mutation-main-alert.node.test.ts",
    test: "still raises the alert when the failed shards could not be read",
  },
  "worktrees-prune.sh: pr list": { stops: LOCAL },
};

const READ_VERBS = new Set(["list", "ls", "view", "download", "diff"]);
const METHOD_FLAGS = new Set(["-X", "--method"]);

/**
 * A `gh` command that reads, named by its words and, for `api`, by its
 * endpoint without the query. `undefined` for one that writes.
 */
function readOf(words: readonly string[]): string | undefined {
  const [noun = "", ...rest] = words;
  if (noun !== "api") {
    const [verb = ""] = rest;
    return READ_VERBS.has(verb) ? `${noun} ${verb}` : undefined;
  }
  const at = rest.findIndex((word) => METHOD_FLAGS.has(word));
  if (at !== -1 && rest[at + 1] !== "GET") return undefined;
  const endpoint = rest.find((word) => /^(?:repos|users|orgs)\//u.test(word));
  return `api ${endpoint?.split("?", 1)[0] ?? "(no endpoint read)"}`;
}

function readsIn(file: string, text: string): string[] {
  return commandsOf(text).flatMap(({ command }) =>
    ghCommandsIn(command)
      .map((words) => readOf(words))
      .filter((read) => read !== undefined)
      .map((read) => `${path.basename(file)}: ${read}`),
  );
}

const files = [
  ...readdirSync(".github/workflows")
    .filter((name) => name.endsWith(".yml"))
    .map((name) => path.join(".github/workflows", name)),
  ...readdirSync("scripts")
    .filter((name) => name.endsWith(".sh"))
    .map((name) => path.join("scripts", name)),
];

const byName = (left: string, right: string): number =>
  left.localeCompare(right);

describe("a read of GitHub's API in a workflow or a script", () => {
  it("is listed with what its failure means, and the list names no read that is gone", () => {
    const found = new Set(
      files.flatMap((file) => readsIn(file, readFileSync(file, "utf8"))),
    );
    expect([...found].toSorted(byName)).toEqual(
      Object.keys(READS).toSorted(byName),
    );
  });

  it.each(
    Object.entries(READS).flatMap(([read, on]) =>
      "fallsBack" in on ? { read, file: on.fallsBack, test: on.test } : [],
    ),
  )("$read falls back, and a test fails that call", ({ file, test }) => {
    const hasTest = readFileSync(file, "utf8").includes(`"${test}"`);
    expect(hasTest, `${file} has no test "${test}"`).toBe(true);
  });
});

describe("the scan", () => {
  it.each([
    [
      'x=$(gh api "repos/$REPO/pulls/$N?per_page=1" --jq .x)',
      "api repos/$REPO/pulls/$N",
    ],
    [
      'gh api -H "Accept: raw" "repos/$REPO/contents/$1"',
      "api repos/$REPO/contents/$1",
    ],
    ["gh api -X GET repos/o/r/pulls -f state=open", "api repos/o/r/pulls"],
    ["if gh run download 4 --dir x; then", "run download"],
    ["gh run list --limit 5 | head -1", "run list"],
  ])("reads %s", (command, read) => {
    expect(readsIn("a/step.sh", command)).toEqual([`step.sh: ${read}`]);
  });

  it.each([
    "gh api -X POST repos/o/r/issues -f title=x",
    "gh pr comment 4 --body-file x",
    "gh pr merge --auto 4",
    "gh cache delete --all",
    'gh "$@"',
    "# gh run list",
  ])("counts no read in %s", (command) => {
    expect(readsIn("step.sh", command)).toEqual([]);
  });
});
