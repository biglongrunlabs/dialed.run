/**
 * `npm run review:codex -- --base <ref>` on a stack of two branches, run
 * from the file in a repository of its own. Codex is a stub that answers
 * with the prompt it was given.
 *
 * In the `node` project because it runs git and the script.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { MIN_CLI } from "../../scripts/review/plan";
import { withoutGitEnv } from "./git-env";

const GIT = "/usr/bin/git";
const TSX = path.resolve("node_modules/.bin/tsx");
const SCRIPT = path.resolve("scripts/review/codex.ts");

const CODEX = `#!/bin/sh
if [ "$1" = --version ]; then echo "codex-cli ${MIN_CLI.join(".")}"; exit; fi
while [ "$1" != -o ]; do shift; done
cat > "$2"
`;

const root = mkdtempSync(path.join(tmpdir(), "codex-review-base-"));
const repo = path.join(root, "repo");

function env(): NodeJS.ProcessEnv {
  return {
    ...withoutGitEnv(process.env),
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
    TMPDIR: root,
    CODEX_HOME: path.join(root, "codex-home"),
    CODEX_BIN: path.join(root, "codex"),
  };
}

function git(...args: string[]): string {
  return execFileSync(GIT, args, {
    cwd: repo,
    env: env(),
    encoding: "utf8",
    timeout: 60_000,
    killSignal: "SIGKILL",
  }).trim();
}

function commit(file: string, text: string): string {
  const target = path.join(repo, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
  git("add", "-A");
  git("commit", "--quiet", "-m", file);
  return git("rev-parse", "HEAD");
}

function review(...args: string[]) {
  return spawnSync(TSX, [SCRIPT, ...args], {
    cwd: repo,
    env: env(),
    encoding: "utf8",
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
}

/**
 * Builds the stack and returns the commit where the upper branch left the
 * lower one, which has moved on since.
 */
function buildStack(): string {
  mkdirSync(repo);
  writeFileSync(path.join(root, "codex"), CODEX);
  chmodSync(path.join(root, "codex"), 0o755);
  git("init", "--quiet");
  const main = commit("scripts/review/codex-prompt.md", "Review it.\n");
  git("update-ref", "refs/remotes/origin/main", main);
  git("checkout", "--quiet", "-b", "lower");
  const fork = commit("src/modules/lower.ts", "db.batch([a]);\n".repeat(20));
  git("checkout", "--quiet", "-b", "upper");
  commit("src/modules/upper.ts", "db.batch([b]);\n");
  git("checkout", "--quiet", "lower");
  commit("src/modules/later.ts", "db.batch([c]);\n");
  git("checkout", "--quiet", "upper");
  return fork;
}

const fork = buildStack();

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("review:codex on a stacked branch", () => {
  it("scans both branches' changes without --base", () => {
    const { status, stdout } = review("--check");
    expect(status).toBe(0);
    expect(stdout).toContain("risky (21 risky lines, threshold 20): a second");
    expect(stdout).toContain("src/modules/lower.ts:1 ");
    expect(stdout).toContain("src/modules/upper.ts:1 ");
  });

  it("scans only the upper branch's changes with --base", () => {
    const { status, stdout } = review("--check", "--base", "lower");
    expect(status).toBe(0);
    expect(stdout.trim().split("\n")).toEqual([
      "not risky (1 risky lines, threshold 20): no review unless the coordinator flags it",
      "  src/modules/upper.ts:1  db.batch([b]);",
    ]);
  });

  it("gives the reviewer the range from where the branches part", () => {
    const { status, stdout } = review("--astra", "--base", "lower");
    expect(status).toBe(0);
    const file = /^review: (\S+) /mu.exec(stdout)?.[1] ?? "";
    expect(readFileSync(file, "utf8")).toContain(
      `The change under review is \`git diff ${fork}...HEAD\``,
    );
  });

  it("names a --base that doesn't exist", () => {
    const { status, stderr } = review("--check", "--base", "no-such-branch");
    expect(status).toBe(1);
    expect(stderr).toContain(
      "--base no-such-branch: git finds no such branch or commit here",
    );
  });
});
