/**
 * `npm run e2e:ci -- --update-snapshots` (#1563): the flag reaches the
 * planner, and the run lists what it re-recorded and is red when the two
 * legs, which share one set of transcripts, do not say the same thing.
 *
 * The script, git and the files are real. A stub `npx` writes the plan
 * that scripts/e2e-ci-plan.ts would, each leg one step that writes the
 * transcript the test gives it.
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

import { describe, expect, it, onTestFinished } from "vitest";

import { withoutGitEnv } from "./git-env";

const GIT = "/usr/bin/git";
const SCRIPT = path.resolve("scripts/e2e-ci.sh");
const PAGE = "e2e/transcripts/page.txt";
const FLAG = "--update-snapshots";

const NPX = `#!/bin/sh
echo "$@" >"$TMPDIR/planner-args"
for plan; do :; done
echo 4123 >"$plan/port"
printf 'dev\\npreview\\n' >"$plan/legs"
mkdir "$plan/dev" "$plan/preview"
printf '# the step\\n%s\\n' "$DEV_STEP" >"$plan/dev/01.sh"
printf '# the step\\n%s\\n' "$PREVIEW_STEP" >"$plan/preview/01.sh"
`;

/**
 * A repository with one committed transcript, saying "old".
 */
function repository() {
  const root = mkdtempSync(path.join(tmpdir(), "e2e-ci-update-"));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const bin = path.join(root, "bin");
  const temporary = path.join(root, "tmp");
  const repo = path.join(root, "repo");
  for (const folder of [bin, temporary, path.join(repo, path.dirname(PAGE))])
    mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(bin, "npx"), NPX);
  chmodSync(path.join(bin, "npx"), 0o755);
  writeFileSync(path.join(repo, PAGE), "old\n");

  const env = {
    ...withoutGitEnv(process.env),
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    TMPDIR: temporary,
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
    // The run's second half, past the machine-wide lock.
    E2E_CI_LOCK_HELD: "1",
  };
  for (const args of [
    ["init", "--quiet"],
    ["add", "."],
    ["commit", "--quiet", "-m", "head"],
  ])
    execFileSync(GIT, args, {
      cwd: repo,
      env,
      timeout: 60_000,
      killSignal: "SIGKILL",
    });

  return {
    run: (steps: { dev: string; preview: string }, ...options: string[]) =>
      spawnSync("/bin/sh", [SCRIPT, ...options], {
        cwd: repo,
        env: { ...env, DEV_STEP: steps.dev, PREVIEW_STEP: steps.preview },
        encoding: "utf8",
        timeout: 60_000,
        killSignal: "SIGKILL",
      }),
    plannerArgs: () =>
      readFileSync(path.join(temporary, "planner-args"), "utf8"),
  };
}

const says = (words: string, file = PAGE) => `echo ${words} >${file}`;

describe("e2e:ci's update mode", () => {
  it("asks the planner for an update and lists what was re-recorded", () => {
    const { run, plannerArgs } = repository();
    const added = "e2e/transcripts/added.txt";
    const both = `${says("new")}; ${says("hello", added)}`;

    const { status, stdout, stderr } = run({ dev: both, preview: both }, FLAG);

    expect(plannerArgs()).toContain(`e2e-ci-plan.ts ${FLAG} /`);
    expect(stdout).toContain("transcripts re-recorded");
    expect(stdout).toContain(` M ${PAGE}`);
    expect(stdout).toContain(`?? ${added}`);
    expect(stdout).toContain("e2e:ci: green: ");
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  });

  it("is red when the second leg re-records what the first wrote", () => {
    const { run } = repository();

    const { status, stdout } = run(
      { dev: says("new"), preview: says("other") },
      FLAG,
    );

    expect(stdout).toContain("preview: its transcripts differ from dev's");
    expect(stdout).toContain("dev-transcripts/page.txt");
    expect(status).toBe(1);
  });

  it("allows a transcript only one leg writes", () => {
    const { run } = repository();
    const steps = {
      dev: "true",
      preview: says("hello", "e2e/transcripts/preview-only.txt"),
    };

    expect(run(steps, FLAG).status).toBe(0);
  });

  it("does not blame the legs' transcripts for a leg that failed", () => {
    const { run } = repository();

    const { status, stdout } = run(
      { dev: "exit 1", preview: says("new") },
      FLAG,
    );

    expect(stdout).toContain("failed dev: the step\n");
    expect(status).toBe(1);
  });

  it("says so when no transcript changed", () => {
    const { run } = repository();

    expect(run({ dev: "true", preview: "true" }, FLAG).stdout).toContain(
      "e2e:ci: no transcript changed",
    );
  });

  it("plans CI's own run without the flag", () => {
    const { run, plannerArgs } = repository();

    const { status, stdout } = run({ dev: "true", preview: "true" });

    expect(plannerArgs()).not.toContain(FLAG);
    expect(stdout).not.toContain("transcript");
    expect(status).toBe(0);
  });

  it("refuses an option it does not know before running anything", () => {
    const { run } = repository();

    const { status, stdout, stderr } = run(
      { dev: "true", preview: "true" },
      "--update-snapshot",
    );

    expect(stderr).toContain("unknown option --update-snapshot.");
    expect({ status, stdout }).toEqual({ status: 2, stdout: "" });
  });
});
