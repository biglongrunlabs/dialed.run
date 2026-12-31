/**
 * **Every check script in package.json runs in CI.**
 *
 * A script named as a check that no workflow runs checks nothing: main can
 * break it and stay green. `format:check` was written, documented and run
 * by nobody, and 43 files drifted (#1778).
 *
 * So a script with `check`, `lint`, `typecheck` or `test` among its name's
 * parts has to be reached from a workflow step, directly, through another
 * script, or as the `pre` or `post` of one. The git hooks do not count: a
 * hook can be missing from a checkout, and CI is what a merge waits for.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * Read as text: the subject is shell inside YAML, and no YAML parser is a
 * direct dependency here; `shell-commands.ts` splits it into words.
 */
import { describe, expect, it } from "vitest";

import packageJson from "../../package.json";
import { commandsOf, wordsOf } from "./shell-commands";
import { workflowsOnDisk } from "./workflow-jobs";

/**
The check scripts no workflow runs, each with why. The list only shrinks.
*/
const NOT_IN_CI: Readonly<Record<string, string>> = {
  "format:check":
    "#1778: files on main fail it, and the CI step it needs is the owner's to add",
  "garmin:check":
    "local by design: it calls Garmin with the owner's personal key (scripts/garmin-check.ts)",
};

type Scripts = Readonly<Record<string, string>>;

const CHECK_WORDS = new Set(["check", "lint", "typecheck", "test"]);
/**
The last part of a script that changes files or never ends, so checks nothing.
*/
const NOT_A_CHECK = new Set(["fix", "watch"]);

function isCheck(name: string): boolean {
  const parts = name.split(":");
  return (
    parts.some((part) => CHECK_WORDS.has(part)) &&
    !NOT_A_CHECK.has(parts.at(-1) ?? "")
  );
}

/**
The package scripts a piece of shell runs: `npm test`, `npm run [--flag] x`.
*/
function scriptsRunBy(shell: string): string[] {
  return commandsOf(shell).flatMap(({ command }) => {
    const words = wordsOf(command);
    return words.flatMap((word, index) => {
      if (word !== "npm") return [];
      const [verb = "", ...rest] = words
        .slice(index + 1)
        .filter((next) => !next.startsWith("-"));
      const named = verb === "run" ? rest : [verb];
      return named.slice(0, 1);
    });
  });
}

/**
Every script these start, their `pre` and `post` and what each runs included.
*/
function reachedFrom(scripts: Scripts, roots: readonly string[]): Set<string> {
  const reached = new Set<string>();
  const visit = (name: string): void => {
    const body = scripts[name];
    if (body === undefined || reached.has(name)) return;
    reached.add(name);
    const next = [`pre${name}`, `post${name}`, ...scriptsRunBy(body)];
    for (const each of next) visit(each);
  };
  for (const root of roots) visit(root);
  return reached;
}

function unreached(scripts: Scripts, workflowShell: string): string[] {
  const reached = reachedFrom(scripts, scriptsRunBy(workflowShell));
  return Object.keys(scripts).filter(
    (name) => isCheck(name) && !reached.has(name),
  );
}

const scripts: Scripts = packageJson.scripts;
const steps = workflowsOnDisk()
  .flatMap(({ jobs }) => jobs.flatMap(({ lines }) => lines))
  .join("\n");

describe("package.json's check scripts", () => {
  it("are found by this scan, so an empty result cannot pass for a clean one", () => {
    expect(Object.keys(scripts).filter((name) => isCheck(name))).toEqual(
      expect.arrayContaining([
        "lint",
        "typecheck",
        "test",
        "check:bundle",
        "diagrams:check",
      ]),
    );
  });

  it("all run in a workflow, but for the ones listed here with a reason", () => {
    expect(new Set(unreached(scripts, steps))).toEqual(
      new Set(Object.keys(NOT_IN_CI)),
    );
  });
});

describe("the scan", () => {
  const made = {
    build: "vite build",
    postbuild: "npm run generate && npm run check:bundle",
    "check:bundle": "tsx check-bundle.ts",
    lint: "eslint . && npm run lint:lockfile",
    "lint:lockfile": "lockfile-lint",
    "lint:fix": "eslint --fix .",
    "pins:check": "tsx pins.ts --check",
    test: "vitest run",
    "test:watch": "vitest",
  };

  it("follows a script into its post script and the scripts it runs", () => {
    const shell = [
      "      - run: npm run build",
      "        run: npm run lint",
      "          if ! npm run --silent pins:check; then",
      "        run: npm test",
    ].join("\n");
    expect(unreached(made, shell)).toEqual([]);
  });

  it("reports a check no step reaches, and not a script that only fixes or watches", () => {
    expect(unreached(made, "        run: npm run build")).toEqual([
      "lint",
      "lint:lockfile",
      "pins:check",
      "test",
    ]);
  });

  it("does not count a step that is commented out", () => {
    expect(unreached({ test: "vitest run" }, "# npm test")).toEqual(["test"]);
  });
});
