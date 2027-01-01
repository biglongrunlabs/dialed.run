/**
 * What a stored Mutation report is matched by
 * (`scripts/dependency-digest.ts`): a bump the tests can feel moves the
 * digest, and one they can't leaves every report good. The script runs as
 * the workflow runs it, in a git repository of its own.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { withoutGitEnv } from "./git-env";

const SCRIPT = path.resolve("scripts/dependency-digest.ts");
const root = mkdtempSync(path.join(tmpdir(), "dependency-digest-"));
const ENV = {
  ...withoutGitEnv(process.env),
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const RUNTIME: Readonly<Record<string, string>> = {
  zod: "4.6.6",
  "@scope/runtime": "1.0.0",
};
const DEVELOPMENT: Readonly<Record<string, string>> = {
  vitest: "4.1.12",
  "@stryker-mutator/core": "10.2.0",
  prettier: "3.10.3",
  "vitest-lookalike": "1.0.0",
};

function git(...args: string[]): string {
  return execFileSync("/usr/bin/git", args, {
    cwd: root,
    encoding: "utf8",
    env: ENV,
    timeout: 60_000,
    killSignal: "SIGKILL",
  }).trim();
}

/**
Writes the two files as npm does, each package at the version given.
*/
function install(changed: Readonly<Record<string, string>> = {}): void {
  const at = (names: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(names).map(([name, version]) => [
        name,
        changed[name] ?? version,
      ]),
    );
  const dependencies = at(RUNTIME);
  const devDependencies = at(DEVELOPMENT);
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ dependencies, devDependencies }),
  );
  const packages = Object.fromEntries(
    Object.entries({ ...dependencies, ...devDependencies }).map(
      ([name, version]) => [`node_modules/${name}`, { version }],
    ),
  );
  writeFileSync(
    path.join(root, "package-lock.json"),
    JSON.stringify({ packages }),
  );
}

function asked(...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
    env: ENV,
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
}

function digests(...args: string[]) {
  const { status, stdout, stderr } = asked(...args);
  expect(status, stderr).toBe(0);
  const lines =
    /^digest=(?<digest>[\da-f]{16})\ntoolchain=(?<toolchain>[\da-f]{16})\n$/u.exec(
      stdout,
    );
  expect(lines, stdout).not.toBeNull();
  return { digest: lines?.groups?.digest, toolchain: lines?.groups?.toolchain };
}

git("init", "--quiet");
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  install();
});

describe("the digests a Mutation report is matched by", () => {
  it("are written as main's stored reports have them", () => {
    // A different answer here matches no report main has: every PR runs cold.
    expect(digests()).toStrictEqual({
      digest: "cdd5ef275e3c1bff",
      toolchain: "e079ce2d09ae1018",
    });
  });

  it.each(["prettier", "vitest-lookalike"])(
    "both stay when %s moves, which no test can feel",
    (name) => {
      const before = digests();
      install({ [name]: "99.0.0" });
      expect(digests()).toStrictEqual(before);
    },
  );

  it.each(["zod", "@scope/runtime"])(
    "part when %s moves: the whole one changes, the test stack's stays",
    (name) => {
      const before = digests();
      install({ [name]: "99.0.0" });
      const after = digests();
      expect(after.digest).not.toBe(before.digest);
      expect(after.toolchain).toBe(before.toolchain);
    },
  );

  it.each(["vitest", "@stryker-mutator/core"])(
    "both change when %s moves",
    (name) => {
      const before = digests();
      install({ [name]: "99.0.0" });
      const after = digests();
      expect(after.digest).not.toBe(before.digest);
      expect(after.toolchain).not.toBe(before.toolchain);
    },
  );

  it("are a commit's own when it is asked for, whatever is here now", () => {
    const before = digests();
    git("add", "package.json", "package-lock.json");
    git("commit", "--quiet", "-m", "before");
    install({ zod: "99.0.0" });
    expect(digests("HEAD")).toStrictEqual(before);
    expect(digests().digest).not.toBe(before.digest);
  });

  it("are not made up for a commit that cannot be read", () => {
    const run = asked("0".repeat(40));
    expect(run.status).not.toBe(0);
    expect(run.stdout).toBe("");
  });
});
