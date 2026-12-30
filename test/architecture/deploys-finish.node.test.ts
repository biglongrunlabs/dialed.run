/**
 * **A job that deploys or migrates is never cancelled by a newer push.**
 *
 * `cancel-in-progress` stops a run wherever it is. On 2026-11-28 a merge
 * cancelled main's run while it was deploying (#1268): a cancel there can
 * land between the migrations and `wrangler deploy`, and leave production's
 * schema ahead of its code. Cancelling a run cancels every job in it, so a
 * job's own group does not protect it, and both levels are read here.
 *
 * A deploying job is one that holds a production environment or runs a
 * command that writes to production. A new one is covered the day it is
 * added.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * Read as text: every workflow is written in one layout, and no YAML parser is
 * a direct dependency here.
 */
import { describe, expect, it } from "vitest";

import { commandsOf } from "./shell-commands";
import type { Workflow, WorkflowJob } from "./workflow-jobs";
import { readWorkflow, valueOf, workflowsOnDisk } from "./workflow-jobs";

const PRODUCTION_ENVIRONMENT = /^(?:name: )?(?:production|github-pages)\b/u;
const WRITES_PRODUCTION =
  /\bwrangler (?:deploy|rollback|versions (?:upload|deploy)|triggers deploy)\b|\bwrangler .*--remote\b|\bnpm run deploy\b|\buses: actions\/deploy-pages@/u;
const DRY_RUN = /--dry-run\b/u;

/**
 * The conditions that are false on main's own pushes, so they cancel a pull
 * request's stale run and never main's. Safe only for a job that runs on a
 * push to main and nowhere else.
 */
const NEVER_ON_MAIN = new Set([
  "${{ github.ref != 'refs/heads/main' }}",
  "${{ github.event_name == 'pull_request' }}",
]);

const JOB_KEYS = 4;

function isDeploying(job: WorkflowJob): boolean {
  const environment = valueOf(job.lines, JOB_KEYS, "environment") ?? "";
  return (
    PRODUCTION_ENVIRONMENT.test(environment) ||
    commandsOf(job.lines.join("\n")).some(
      ({ command }) =>
        !DRY_RUN.test(command) && WRITES_PRODUCTION.test(command),
    )
  );
}

function needsOf(job: WorkflowJob): string[] {
  return (valueOf(job.lines, JOB_KEYS, "needs") ?? "").match(/[\w-]+/gu) ?? [];
}

/**
A condition's top level: every parenthesised group taken out.
*/
function outsideParentheses(condition: string): string {
  const inner = condition.replaceAll(/\([^()]*\)/gu, "");
  return inner === condition ? condition : outsideParentheses(inner);
}

/**
 * Does the job run on a push and on no other event? Its own `if:` says so,
 * or a job it needs does: a skipped job skips the ones that need it, unless
 * their `if:` asks to run anyway.
 */
function doesRunOnPushOnly(workflow: Workflow, job: WorkflowJob): boolean {
  const condition = valueOf(job.lines, JOB_KEYS, "if") ?? "";
  const terms = outsideParentheses(condition);
  if (terms.includes("||")) return false;
  if (terms.includes("github.event_name == 'push'")) return true;
  if (/\b(?:always|cancelled|failure)\(\)/u.test(condition)) return false;
  return workflow.jobs.some(
    (other) =>
      needsOf(job).includes(other.name) && doesRunOnPushOnly(workflow, other),
  );
}

/**
Does the job run on a push to main and on nothing else?
*/
function doesRunOnMainOnly(workflow: Workflow, job: WorkflowJob): boolean {
  const triggers = valueOf(workflow.head, 0, "on") ?? "";
  return (
    /\bpush: branches: \[main\]/u.test(triggers) &&
    doesRunOnPushOnly(workflow, job)
  );
}

/**
The `cancel-in-progress` a `concurrency:` block sets; `false` when unset.
*/
function cancelIn(lines: readonly string[], indent: number): string {
  const block = valueOf(lines, indent, "concurrency") ?? "";
  return (
    /\bcancel-in-progress: (\$\{\{.*?\}\}|\S+)/u.exec(block)?.[1] ?? "false"
  );
}

/**
Each deploying job a newer push can cancel, with the setting that lets it.
*/
function cancellable(workflow: Workflow): string[] {
  return workflow.jobs
    .filter((job) => isDeploying(job))
    .flatMap((job) =>
      [
        { level: "workflow", cancel: cancelIn(workflow.head, 0) },
        { level: "job", cancel: cancelIn(job.lines, JOB_KEYS) },
      ]
        .filter(({ cancel }) => {
          if (cancel === "false") return false;
          const isMainOnly = doesRunOnMainOnly(workflow, job);
          return !isMainOnly || !NEVER_ON_MAIN.has(cancel);
        })
        .map(
          ({ level, cancel }) =>
            `${workflow.file}:${job.name} (${level}: ${cancel})`,
        ),
    );
}

const workflows = workflowsOnDisk();

describe("a job that deploys or migrates", () => {
  it("is found by this scan, so an empty result cannot pass for a clean one", () => {
    const found = workflows.flatMap((workflow) =>
      workflow.jobs
        .filter((job) => isDeploying(job))
        .map((job) => `${workflow.file}:${job.name}`),
    );
    expect(found).toEqual(
      expect.arrayContaining([
        "ci.yml:deploy",
        "ci.yml:promote",
        "ci.yml:card-assets-upload",
        "diagrams-pages.yml:deploy",
      ]),
    );
    // `test` runs `wrangler deploy --dry-run`, and `e2e` migrates locally.
    expect(found).not.toContain("ci.yml:test");
    expect(found).not.toContain("ci.yml:e2e");
  });

  it("is never under a cancel-in-progress a push to main can trigger", () => {
    expect(workflows.flatMap((workflow) => cancellable(workflow))).toEqual([]);
  });
});

/**
A workflow with one deploying job, each part as given.
*/
function workflowWith(parts: {
  readonly cancel: string;
  readonly on?: string;
  readonly condition?: string;
  readonly jobCancel?: string;
  readonly step?: string;
}): Workflow {
  return readWorkflow(
    "made-up.yml",
    [
      "on:",
      "  pull_request:",
      "  push:",
      `    ${parts.on ?? "branches: [main]"}`,
      "concurrency:",
      "  group: made-up-${{ github.ref }}",
      `  cancel-in-progress: ${parts.cancel}`,
      "jobs:",
      "  build:",
      "    if: github.event_name == 'push'",
      "    steps:",
      "      - run: npm run build",
      "  ship:",
      "    needs: [build]",
      `    if: ${parts.condition ?? "needs.build.result == 'success'"}`,
      "    concurrency:",
      "      group: production",
      `      cancel-in-progress: ${parts.jobCancel ?? "false"}`,
      "    steps:",
      `      - run: ${parts.step ?? "npx wrangler deploy"}`,
      "",
    ].join("\n"),
  );
}

const NOT_MAIN = "${{ github.ref != 'refs/heads/main' }}";

describe("the scan reports", () => {
  it("the workflow #1268 fixed, whose own job group protected nothing", () => {
    expect(cancellable(workflowWith({ cancel: "true" }))).toEqual([
      "made-up.yml:ship (workflow: true)",
    ]);
  });

  it("a deploying job whose own group cancels", () => {
    expect(
      cancellable(workflowWith({ cancel: "false", jobCancel: "true" })),
    ).toEqual(["made-up.yml:ship (job: true)"]);
  });

  it.each([
    "npx wrangler d1 migrations apply dialed-core --remote",
    'npx wrangler versions deploy "$NEW@100%"',
    "npx wrangler triggers deploy",
    "npm run deploy",
  ])("a job that runs %s", (step) => {
    expect(cancellable(workflowWith({ cancel: "true", step }))).toHaveLength(1);
  });

  it.each([
    "always()",
    "github.event_name == 'push' || vars.PREVIEW == 'true'",
    "always() && (github.event_name == 'push' || vars.PREVIEW == 'true')",
  ])(
    "a condition that spares main, on a job a pull request can reach by %s",
    (condition) => {
      expect(
        cancellable(workflowWith({ cancel: NOT_MAIN, condition })),
      ).toHaveLength(1);
    },
  );

  it("a condition that spares main, in a workflow another branch's push starts", () => {
    expect(
      cancellable(
        workflowWith({ cancel: NOT_MAIN, on: 'branches: [main, "next"]' }),
      ),
    ).toHaveLength(1);
  });
});

describe("the scan lets through", () => {
  it.each(["false", ...NEVER_ON_MAIN])("cancel-in-progress: %s", (cancel) => {
    expect(cancellable(workflowWith({ cancel }))).toEqual([]);
  });

  it.each([
    "npx wrangler deploy --dry-run",
    "npx wrangler d1 migrations apply dialed-core --local",
  ])("a cancellable job that only runs %s", (step) => {
    expect(cancellable(workflowWith({ cancel: "true", step }))).toEqual([]);
  });
});
