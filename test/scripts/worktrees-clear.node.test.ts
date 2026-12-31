/**
 * `scripts/worktrees-clear.sh` and the low-disk warning (design 525), on a
 * throwaway machine (`ios-machine.ts`). Its worktrees ignore what this repo
 * ignores.
 *
 * In the `node` project because it runs a shell.
 */
import { spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";

import { describe, expect, it, onTestFinished } from "vitest";

import { newMachine, type Machine, type Run } from "./ios-machine";

const REBUILT = [
  "ios/Packages/Closet/.build/checkouts/library/.git/HEAD",
  "ios/Tools/DerivedData/log",
  "ios/.derived/dd/product",
  "ios/.derived/dd-second/product",
  "ios/.derived/built",
  "ios/.derived/generator/tool",
  "ios/.derived/generator-kept/client.swift",
  "dist/client/app.js",
  ".stryker-tmp/sandbox/file",
];

/**
What a run left, which no build makes again.
*/
const RESULTS = [
  "ios/.derived/results/video-1/demo.mp4",
  "ios/.derived/not-known-yet/file",
  "reports/mutation/report.html",
  "test-results/demo/video.webm",
  "playwright-report/index.html",
  ".vitest-attachments/shot.png",
];

const KEPT = [
  "ios/.derived/lane.env",
  "ios/UITests/Scratch/DemoTests.swift",
  "ios/UITests/Scratch/.build/file",
  ".dev.vars",
  ".wrangler/state/local.sqlite",
  ".guardrails/state/commit-pass.json",
  "notes-not-committed.md",
];

const INSTALLED = "node_modules/library/index.js";

function fill(tree: string, files: readonly string[]): void {
  for (const file of files) {
    const target = path.join(tree, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file);
  }
}

function present(tree: string, files: readonly string[]): string[] {
  return files.filter((file) => existsSync(path.join(tree, file)));
}

function worktree(machine: Machine): string {
  const tree = machine.addWorktree("lane");
  copyFileSync(".gitignore", path.join(tree, ".gitignore"));
  fill(tree, [...REBUILT, ...RESULTS, ...KEPT, INSTALLED]);
  return tree;
}

function clear(machine: Machine, ...args: string[]): Run {
  return machine.run("sh", [
    path.join(machine.repo, "scripts/worktrees-clear.sh"),
    ...args,
  ]);
}

/**
A process group of its own, as another session's command has.
*/
function startElsewhere(cwd: string, ...args: string[]): void {
  const { pid } = spawn("/bin/sh", ["-c", "sleep 300; :", ...args], {
    cwd,
    detached: true,
    stdio: "ignore",
  });
  if (pid === undefined) throw new Error("sh did not start");
  onTestFinished(() => {
    process.kill(-pid, "SIGKILL");
  });
}

describe("worktrees-clear.sh", () => {
  it("lists what it would remove, with sizes, and removes nothing", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    writeFileSync(path.join(tree, "dist/big"), Buffer.alloc(3 * 1024 * 1024));
    const run = clear(machine, tree);
    expect(run.status).toBe(0);
    expect(run.out).toMatch(/^remove {2}4 MB {2}dist$/m);
    expect(run.out).toMatch(
      /^remove {2}\d+ MB {2}ios\/Packages\/Closet\/\.build$/m,
    );
    expect(run.out).toContain("Nothing changed.");
    expect(run.out).not.toContain("node_modules");
    expect(present(tree, REBUILT)).toEqual(REBUILT);
  });

  it("removes what can be rebuilt, and nothing else", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    const run = clear(machine, "--yes", tree);
    expect(run.status).toBe(0);
    expect(run.out).not.toContain("Nothing changed.");
    expect(present(tree, REBUILT)).toEqual([]);
    const others = [...RESULTS, ...KEPT, INSTALLED];
    expect(present(tree, others)).toEqual(others);
    expect(machine.git(tree, "status", "--porcelain")).toBe(
      "M .gitignore\n?? notes-not-committed.md",
    );
  });

  it("lists a run's results as kept, and removes them only when asked", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    const kept = clear(machine, "--yes", tree);
    expect(kept.out).toMatch(
      /^kept {2}\d+ MB {2}ios\/\.derived\/results \(results: --results removes them\)$/m,
    );
    expect(kept.out).toMatch(/^kept {2}\d+ MB {2}test-results /m);
    expect(present(tree, RESULTS)).toEqual(RESULTS);
    const run = clear(machine, "--yes", "--results", tree);
    expect(run.out).toMatch(/^removed {2}\d+ MB {2}ios\/\.derived\/results$/m);
    expect(run.out).not.toContain("kept");
    expect(present(tree, [...RESULTS, ...KEPT])).toEqual(KEPT);
  });

  it("removes the npm install only when asked", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    clear(machine, "--yes", "--node-modules", tree);
    expect(present(tree, [INSTALLED, ...KEPT])).toEqual(KEPT);
  });

  it("clears the worktree it runs in when none is named, piped or not", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    const run = machine.run("sh", [
      "-c",
      'cd "$1" && sh scripts/worktrees-clear.sh --yes | cat',
      "sh",
      tree,
    ]);
    expect(run.out).toContain(`in all, from ${tree}`);
    expect(present(tree, REBUILT)).toEqual([]);
  });

  it("leaves a listed path that is tracked, not ignored, or a link", () => {
    const machine = newMachine();
    const tree = machine.addWorktree("lane");
    writeFileSync(path.join(tree, ".gitignore"), "dist\ntest-results\n");
    fill(tree, [
      "dist/tracked.js",
      "playwright-report/index.html",
      "elsewhere/report",
    ]);
    machine.git(tree, "add", "--force", "dist/tracked.js");
    symlinkSync("elsewhere", path.join(tree, "test-results"));
    expect(clear(machine, "--yes", "--results", tree).out).toMatch(
      /^removed {2}0 MB in all/,
    );
    const files = [
      "dist/tracked.js",
      "playwright-report/index.html",
      "test-results/report",
    ];
    expect(present(tree, files)).toEqual(files);
  });

  it("refuses while a process runs in the worktree, and names it", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    startElsewhere(path.join(tree, "ios"));
    const run = clear(machine, "--yes", tree);
    expect(run.status).toBe(1);
    expect(run.out).toMatch(/^\d+ \/bin\/sh -c sleep 300/m);
    expect(run.out).toContain(`refused: the processes above run in ${tree}`);
    expect(present(tree, REBUILT)).toEqual(REBUILT);
  });

  it("refuses while a command elsewhere names the worktree, not its neighbour", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    startElsewhere(machine.directory, `${tree}-2/ios`);
    expect(clear(machine, tree).status).toBe(0);
    startElsewhere(machine.directory, "--package-path", `${tree}/ios`);
    expect(clear(machine, "--yes", tree).status).toBe(1);
    expect(present(tree, REBUILT)).toEqual(REBUILT);
  });

  it("refuses when it cannot list the processes", () => {
    const machine = newMachine();
    const tree = worktree(machine);
    const lsof = path.join(machine.directory, "bin/lsof");
    writeFileSync(lsof, "#!/bin/sh\nexit 1\n");
    chmodSync(lsof, 0o755);
    const run = clear(machine, "--yes", tree);
    expect(run.status).toBe(1);
    expect(run.out).toContain("could not list the processes");
    expect(present(tree, REBUILT)).toEqual(REBUILT);
  });

  it("refuses the primary checkout, and a folder that is no worktree", () => {
    const machine = newMachine();
    fill(machine.repo, [INSTALLED]);
    const primary = clear(machine, "--yes", "--node-modules", machine.repo);
    expect(primary.status).toBe(1);
    expect(primary.out).toContain("is the primary checkout");
    expect(present(machine.repo, [INSTALLED])).toEqual([INSTALLED]);
    expect(clear(machine, "--yes", machine.directory).out).toContain(
      "is not a worktree of this repo",
    );
    expect(clear(machine, "--all").status).toBe(2);
  });
});

describe("the low-disk warning", () => {
  const GB = 1024 * 1024;

  it("shows under 15 GB, and the lane still comes up", () => {
    const machine = newMachine();
    machine.write("free-kb", String(15 * GB - 1));
    const run = machine.script(machine.repo, "lane-up", "a");
    expect(run.out).toContain("WARN disk: 14 GB free, under 15;");
    expect(run.out).toContain("RESULT lane-up passed");
  });

  it("does not show at 15 GB", () => {
    const machine = newMachine();
    machine.write("free-kb", String(15 * GB));
    expect(machine.script(machine.repo, "lane-up", "a").out).not.toContain(
      "WARN disk",
    );
  });
});
