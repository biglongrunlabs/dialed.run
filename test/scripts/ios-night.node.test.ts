/**
 * When a night at the largest text size runs, and when it skips (design 528).
 * A skipped night counts as green and closes the red night's issue. So it may
 * skip only when these exact files have passed at night before: comparing with
 * the night before instead would close the issue while main is still red.
 *
 * Runs `ios.yml`'s own step in a repository made for the test, with a stub
 * `gh` (`./workflow-step.ts`) that answers only for the newest green night.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { withoutGitEnv } from "./git-env";
import { runStep, scriptOf } from "./workflow-step";

const GIT = "/usr/bin/git";
const WORKFLOW = readFileSync(".github/workflows/ios.yml", "utf8");
const STEP = "Does this touch the app";
const GREEN_NIGHTS =
  "repos/owner/repo/actions/workflows/ios.yml/runs?event=schedule&branch=main&status=success&per_page=1";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function repository() {
  const root = mkdtempSync(path.join(tmpdir(), "ios-night-"));
  roots.push(root);
  const git = (...args: readonly string[]): string =>
    execFileSync(GIT, args, {
      cwd: root,
      encoding: "utf8",
      env: {
        ...withoutGitEnv(process.env),
        GIT_AUTHOR_NAME: "test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      },
      timeout: 60_000,
      killSignal: "SIGKILL",
    }).trim();
  git("init", "--quiet", "--initial-branch=main");
  return {
    commit(file: string, text: string): string {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
      git("add", "--", file);
      git("commit", "--quiet", "-m", text);
      return git("rev-parse", "HEAD");
    },
    /**
    What the step says of a night now, when the newest green one ran at `green`.
    */
    tonight(green?: string): string {
      const { status, stderr, output } = runStep(scriptOf(WORKFLOW, STEP), {
        cwd: root,
        env: {
          GITHUB_EVENT_NAME: "schedule",
          GITHUB_REPOSITORY: "owner/repo",
        },
        routes: {
          [GREEN_NIGHTS]: {
            workflow_runs: green === undefined ? [] : [{ head_sha: green }],
          },
        },
      });
      expect(status, stderr).toBe(0);
      return output.trim();
    },
  };
}

describe("a night at the largest text size", () => {
  it("runs again after a red night with no change since, so its issue stays open", () => {
    const repo = repository();
    const green = repo.commit("ios/App.swift", "good");
    repo.commit("ios/App.swift", "broken, and red last night");
    expect(repo.tonight(green)).toBe("ios=true");
  });

  it("runs when no night has passed yet", () => {
    const repo = repository();
    repo.commit("ios/App.swift", "new");
    expect(repo.tonight()).toBe("ios=true");
  });

  it("skips when a red night's change was reverted to what last passed", () => {
    const repo = repository();
    const green = repo.commit("ios/App.swift", "good");
    repo.commit("ios/App.swift", "broken, and red last night");
    repo.commit("ios/App.swift", "good");
    expect(repo.tonight(green)).toBe("ios=false");
  });

  it("skips when a red night passed on its re-run and only the website changed", () => {
    const repo = repository();
    const green = repo.commit("ios/App.swift", "good");
    repo.commit("src/page.ts", "website");
    expect(repo.tonight(green)).toBe("ios=false");
  });
});
