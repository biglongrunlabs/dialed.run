/**
 * `scripts/worktrees-install.sh` (design 526), on a throwaway machine
 * (`ios-machine.ts`) whose `npm` records its calls, and whose `cp` clones on
 * macOS and copies on CI's Linux.
 *
 * In the `node` project because it runs a shell.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";

import { describe, expect, it } from "vitest";

import { newMachine, type Machine, type Run } from "./ios-machine";

const LIBRARY = { version: "1.0.0", integrity: "sha512-library" };
const LOCKED = {
  "": { name: "app" },
  "node_modules/library": LIBRARY,
  "node_modules/for-linux": { version: "2.0.0", optional: true },
};
const INSTALLED = { "node_modules/library": LIBRARY };

const NPM = `#!/bin/sh
echo "npm $*" >>"$MACHINE/calls"
[ "$1" != ci ] || { mkdir node_modules && echo ci >node_modules/made-by; }
`;

function stub(machine: Machine, name: string, text: string): void {
  const file = path.join(machine.directory, "bin", name);
  writeFileSync(file, text);
  chmodSync(file, 0o755);
}

function put(tree: string, file: string, content: unknown): void {
  const target = path.join(tree, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    target,
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

function read(tree: string, file: string): string {
  return readFileSync(path.join(tree, file), "utf8");
}

/**
What tools keep in an install: newer than npm's list, and never copied.
*/
const CACHES = [
  "node_modules/.cache/file",
  "node_modules/.mf/file",
  "node_modules/.vite/file",
  "node_modules/.vite-temp/file",
  "node_modules/library/.fallow-verified",
];

/**
npm's own list, a minute younger than the files put before it.
*/
function putList(tree: string, packages: unknown): void {
  const file = "node_modules/.package-lock.json";
  put(tree, file, { packages });
  const earlier = new Date(Date.now() - 60_000);
  utimesSync(
    path.join(tree, "node_modules/library/index.js"),
    earlier,
    earlier,
  );
}

interface Trees {
  readonly machine: Machine;
  /**
  A worktree with its install done.
  */
  readonly source: string;
  /**
  A new one with none.
  */
  readonly fresh: string;
}

function twoWorktrees(): Trees {
  const machine = newMachine();
  stub(machine, "npm", NPM);
  if (process.platform !== "darwin")
    stub(machine, "cp", '#!/bin/sh\nshift\nexec /bin/cp -Rp "$@"\n');
  const [source, fresh] = ["source", "fresh"].map((branch) => {
    const tree = machine.addWorktree(branch);
    put(tree, "package.json", { allowScripts: { library: true } });
    put(tree, "package-lock.json", { packages: LOCKED });
    put(tree, ".npmrc", "strict-allow-scripts=true\n");
    put(tree, "mise.toml", "node = 24\n");
    return tree;
  });
  if (source === undefined || fresh === undefined) throw new Error("no trees");
  put(source, "node_modules/library/index.js", "library");
  putList(source, INSTALLED);
  for (const cache of CACHES) put(source, cache, "about the source");
  return { machine, source, fresh };
}

function install({ machine, fresh }: Trees): Run {
  return machine.run("sh", [path.join(fresh, "scripts/worktrees-install.sh")]);
}

function npmCalls(machine: Machine): readonly string[] {
  return machine.calls().filter((call) => call.startsWith("npm "));
}

/**
That the worktree got its install from npm, and nothing half-made is left.
*/
function expectInstalledByNpm(trees: Trees): void {
  expect(install(trees).status).toBe(0);
  expect(npmCalls(trees.machine)).toEqual(["npm ci"]);
  expect(read(trees.fresh, "node_modules/made-by")).toBe("ci\n");
  expect(existsSync(path.join(trees.fresh, "node_modules.part"))).toBe(false);
}

describe("worktrees-install.sh", () => {
  it("clones a worktree's install, without its caches, then runs prepare", () => {
    const trees = twoWorktrees();
    const { machine, source, fresh } = trees;
    const run = install(trees);
    expect(run.status).toBe(0);
    expect(run.out).toContain(`cloned node_modules from ${source}`);
    expect(read(fresh, "node_modules/library/index.js")).toBe("library");
    for (const cache of CACHES)
      expect(existsSync(path.join(fresh, cache))).toBe(false);
    expect(npmCalls(machine)).toEqual(["npm run --if-present prepare"]);
    expect(machine.git(fresh, "status", "--porcelain")).not.toContain(
      "node_modules",
    );
  });

  it("gives a copy whose writes the source never sees", () => {
    const trees = twoWorktrees();
    install(trees);
    put(trees.fresh, "node_modules/library/index.js", "changed");
    expect(read(trees.source, "node_modules/library/index.js")).toBe("library");
    for (const cache of CACHES)
      expect(read(trees.source, cache)).toBe("about the source");
  });

  it.each([
    ["package-lock.json", { packages: { ...LOCKED, "node_modules/new": {} } }],
    [".npmrc", "strict-allow-scripts=false\n"],
    ["mise.toml", "node = 26\n"],
    ["package.json", { allowScripts: {} }],
  ])("runs npm ci when the source's %s differs", (file, content) => {
    const trees = twoWorktrees();
    put(trees.source, file, content);
    expectInstalledByNpm(trees);
  });

  it.each([
    ["lacks a package", {}],
    [
      "holds another version",
      { "node_modules/library": { ...LIBRARY, version: "1.0.1" } },
    ],
    [
      "holds other contents",
      { "node_modules/library": { ...LIBRARY, integrity: "sha512-other" } },
    ],
    [
      "holds a package too many",
      { ...INSTALLED, "node_modules/extra": LIBRARY },
    ],
  ])("runs npm ci when the source's install %s", (_, packages) => {
    const trees = twoWorktrees();
    putList(trees.source, packages);
    expectInstalledByNpm(trees);
  });

  it("runs npm ci when the source's own install is under way", () => {
    const trees = twoWorktrees();
    rmSync(path.join(trees.source, "node_modules/.package-lock.json"));
    expectInstalledByNpm(trees);
  });

  it("runs npm ci when the source holds a file newer than npm's list", () => {
    const trees = twoWorktrees();
    const file = "node_modules/half-installed/index.js";
    put(trees.source, file, "new");
    const later = new Date(Date.now() + 60_000);
    utimesSync(path.join(trees.source, file), later, later);
    expectInstalledByNpm(trees);
  });

  it("runs npm ci when the source changes while it is copied", () => {
    const trees = twoWorktrees();
    stub(
      trees.machine,
      "cp",
      `#!/bin/sh\n/bin/cp -Rp "$2" "$3"\necho '{}' >"$2/.package-lock.json"\n`,
    );
    const run = install(trees);
    expect(run.out).toContain(
      `could not clone node_modules from ${trees.source}`,
    );
    expect(read(trees.fresh, "node_modules/made-by")).toBe("ci\n");
  });

  it("runs npm ci when the copy fails partway", () => {
    const trees = twoWorktrees();
    stub(
      trees.machine,
      "cp",
      '#!/bin/sh\nmkdir "$3" && echo half >"$3/half"\nexit 1\n',
    );
    expectInstalledByNpm(trees);
  });

  it("leaves a node_modules that is already there", () => {
    const trees = twoWorktrees();
    put(trees.fresh, "node_modules/library/index.js", "mine");
    expect(install(trees).status).toBe(1);
    expect(read(trees.fresh, "node_modules/library/index.js")).toBe("mine");
    expect(npmCalls(trees.machine)).toEqual([]);
  });
});
