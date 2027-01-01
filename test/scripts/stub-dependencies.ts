/**
 * The dependencies of a made-up main, for the tests that ask which of its
 * Mutation runs a PR's match: one runtime package and the test runner.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

const RUNTIME = { zod: "4.6.6" };
const TEST_STACK = { vitest: "4.1.12" };

export const DEPENDENCY_FILES = ["package.json", "package-lock.json"] as const;

/**
Writes package.json and its lockfile into `cwd`.
*/
export function writeDependencies(cwd: string): void {
  const [manifest, lockfile] = DEPENDENCY_FILES;
  writeFileSync(
    path.join(cwd, manifest),
    JSON.stringify({ dependencies: RUNTIME, devDependencies: TEST_STACK }),
  );
  const packages = Object.fromEntries(
    Object.entries({ ...RUNTIME, ...TEST_STACK }).map(([name, version]) => [
      `node_modules/${name}`,
      { version },
    ]),
  );
  writeFileSync(path.join(cwd, lockfile), JSON.stringify({ packages }));
}

/**
What the workflow's own script answers in `cwd`: the whole digest, and the
test stack's alone.
*/
export function digestsIn(cwd: string): {
  readonly digest: string;
  readonly toolchain: string;
} {
  const [digest = "", toolchain = ""] = execFileSync(
    process.execPath,
    [path.resolve("scripts/dependency-digest.ts")],
    { cwd, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
  )
    .trim()
    .split("\n")
    .map((line) => line.slice(line.indexOf("=") + 1));
  return { digest, toolchain };
}
