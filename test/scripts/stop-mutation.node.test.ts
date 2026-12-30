/**
 * CI stops a pull request's Mutation run when its test job fails (design
 * 485). The step is run as the workflow holds it, against a stub `gh`: which
 * run it cancels, and which it must leave alone.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { runStep, scriptOf } from "./workflow-step";

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
const script = scriptOf(workflow, "Cancel this pull request's Mutation run");

const HEAD = "a".repeat(40);
const LIST = `repos/o/r/actions/workflows/mutation.yml/runs?head_sha=${HEAD}&event=pull_request&per_page=100`;
const cancelOf = (id: number) => `repos/o/r/actions/runs/${String(id)}/cancel`;

function mutationRun(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    status: "in_progress",
    head_sha: HEAD,
    pull_requests: [{ number: 7 }],
    ...over,
  };
}

function stop(
  runs: readonly unknown[],
  routes: Readonly<Record<string, unknown>> = {},
) {
  return runStep(script, {
    env: { REPO: "o/r", PR_NUMBER: "7", HEAD_SHA: HEAD, GH_TOKEN: "stub" },
    routes: { [LIST]: { workflow_runs: runs }, ...routes },
  });
}

describe("the Mutation run of a pull request whose tests failed", () => {
  it.each(["in_progress", "queued", "pending", "waiting"])(
    "is cancelled while it is %s, and the notice says why and how to re-run it",
    (status) => {
      const run = stop([mutationRun(41, { status })], { [cancelOf(41)]: {} });

      expect(run.status).toBe(0);
      expect(run.calls).toStrictEqual([`api ${LIST}`, `api ${cancelOf(41)}`]);
      expect(run.stdout).toContain(
        "The tests failed on this commit, so its Mutation run was stopped.",
      );
      expect(run.stdout).toContain("gh run rerun 41 --failed");
    },
  );

  it.each([
    ["has finished", { status: "completed" }],
    ["is for another commit", { head_sha: "b".repeat(40) }],
    ["is another pull request's", { pull_requests: [{ number: 8 }] }],
    [
      "names a second pull request too",
      { pull_requests: [{ number: 7 }, { number: 8 }] },
    ],
    ["names no pull request", { pull_requests: [] }],
  ])("is left alone when it %s", (_why, over) => {
    const run = stop([mutationRun(41, over)]);

    expect(run.status).toBe(0);
    expect(run.calls).toStrictEqual([`api ${LIST}`]);
    expect(run.stdout).toContain("No Mutation run is still going");
  });

  it("is not an error when there is none", () => {
    expect(stop([]).status).toBe(0);
  });

  it("is not an error when it finished before the cancel arrived", () => {
    const run = stop([mutationRun(41), mutationRun(42)], {
      "repos/o/r/actions/runs/41": { status: "completed" },
      [cancelOf(42)]: {},
    });

    expect(run.status).toBe(0);
    expect(run.stdout).toContain("run 41 finished before");
    expect(run.stdout).toContain("gh run rerun 42 --failed");
    expect(run.stdout).not.toContain("gh run rerun 41");
  });

  it("fails the job when it will not cancel and is still going", () => {
    const run = stop([mutationRun(41)], {
      "repos/o/r/actions/runs/41": { status: "in_progress" },
    });

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("::error::Mutation run 41 could not be");
  });

  it("fails the job when GitHub will not list the runs", () => {
    const run = stop([], { [LIST]: undefined });

    expect(run.status).not.toBe(0);
    expect(run.stdout).not.toContain("No Mutation run");
  });
});

describe("the job that stops it", () => {
  const start = workflow.indexOf("\n  stop-mutation:\n");
  const job = workflow.slice(start, workflow.indexOf("\n  changes:\n"));

  it("runs only when the test job failed, on a pull request from this repository", () => {
    expect(job).toContain(
      [
        "    needs: test",
        "    if: >-",
        "      !cancelled() && needs.test.result == 'failure' &&",
        "      github.event_name == 'pull_request' &&",
        "      github.event.pull_request.head.repo.full_name == github.repository",
        "",
      ].join("\n"),
    );
  });

  it("holds the only `actions: write` in CI, and checks nothing out", () => {
    expect(workflow.match(/actions: write$/gmu)).toHaveLength(1);
    expect(job).toContain("    permissions:\n      actions: write\n    steps:");
    expect(job).not.toContain("actions/checkout");
  });
});
