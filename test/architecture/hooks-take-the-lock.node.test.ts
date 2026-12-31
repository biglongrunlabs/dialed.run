/**
 * **A heavy command in a hook runs under the machine-wide gate lock.**
 *
 * Several lanes push from one machine. When the pre-push hook ran the build
 * and the whole suite outside the lock, two or three suites ran side by
 * side, tests timed out, and pushes with nothing wrong were blocked
 * (#1015). `guardrails lock -- <command>` is what makes them queue.
 *
 * This reads every command a hook can start: the git hooks, the Claude and
 * Codex hooks, and `ship.preflight`, which the pre-push hook runs and which
 * takes no lock of its own. A command is heavy when it runs the test suite,
 * the browser suite, Stryker or the build, itself or through a package
 * script. The gate is not: it holds the lock around its own Stryker run.
 * `init-drift.node.test.ts` pins the preflight as it is today; this holds
 * whatever is added next.
 *
 * In the `node` project because it reads the tree from disk.
 *
 * Read as text: a hook is shell, with no shell parser a direct dependency
 * here; `shell-commands.ts` splits it into words.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import guardrailsConfig from "../../guardrails.config.json";
import packageJson from "../../package.json";
import { commandsOf, isCommandEnd, wordsOf } from "./shell-commands";

type Scripts = Readonly<Record<string, string>>;

const HEAVY = new Set(["vitest", "playwright", "stryker"]);
/**
The guardrails command by its path, or as the git hooks name it.
*/
const GUARDRAILS_CLI = /(?:^|\/)guardrails-core\/dist\/cli\.mjs$|^\$cli$/u;
const SHELLS = new Set(["sh", "bash", "/bin/sh", "/bin/bash"]);

/**
Each simple command in a piece of shell, as its words.
*/
function simpleCommands(shell: string): string[][] {
  return commandsOf(shell).flatMap(({ command }) => {
    const commands: string[][] = [[]];
    for (const word of wordsOf(command)) {
      if (isCommandEnd(word)) commands.push([]);
      else commands.at(-1)?.push(word);
    }
    return commands.filter((words) => words.length > 0);
  });
}

/**
Does this command run what follows it under the gate lock?
*/
function doesTakeTheLock(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      GUARDRAILS_CLI.test(word) &&
      words[index + 1] === "lock" &&
      words[index + 2] === "--",
  );
}

/**
The package script a command runs, with its `pre` and `post`.
*/
function scriptsOf(words: readonly string[], scripts: Scripts): string[] {
  const at = words.indexOf("npm");
  if (at === -1) return [];
  const [verb = "", target = ""] = words
    .slice(at + 1)
    .filter((word) => !word.startsWith("-"));
  const name = verb === "run" ? target : verb;
  return [`pre${name}`, name, `post${name}`].flatMap((key) =>
    Object.hasOwn(scripts, key) ? (scripts[key] ?? "") : [],
  );
}

/**
The heavy commands a piece of shell starts without the lock, as written.
*/
function unlocked(shell: string, scripts: Scripts): string[] {
  return simpleCommands(shell)
    .filter((words) => isHeavyUnlocked(words, scripts))
    .map((words) => words.join(" "));
}

function isHeavyUnlocked(words: readonly string[], scripts: Scripts): boolean {
  if (doesTakeTheLock(words)) return false;
  if (words.some((word) => HEAVY.has(word))) return true;
  if (words.includes("vite") && words.includes("build")) return true;
  const inner = SHELLS.has(words[0] ?? "") ? words.slice(1) : [];
  return [...inner, ...scriptsOf(words, scripts)].some(
    (nested) => unlocked(nested, scripts).length > 0,
  );
}

/**
Every `"command"` in a hooks file, however deep.
*/
function commandsIn(value: unknown): string[] {
  return typeof value !== "object" || value === null
    ? []
    : Object.entries(value).flatMap(([key, child]: [string, unknown]) =>
        key === "command" && typeof child === "string"
          ? child
          : commandsIn(child),
      );
}

const HOOK_SETTINGS = [".claude/settings.json", ".codex/hooks.json"];
const GIT_HOOKS = readdirSync(".githooks").map((name) =>
  path.join(".githooks", name),
);

const sources: { from: string; shell: string }[] = [
  ...GIT_HOOKS.map((file) => ({
    from: file,
    shell: readFileSync(file, "utf8"),
  })),
  ...HOOK_SETTINGS.flatMap((file) => {
    const settings: unknown = JSON.parse(readFileSync(file, "utf8"));
    return commandsIn(settings).map((shell) => ({ from: file, shell }));
  }),
  ...guardrailsConfig.ship.preflight.map((shell) => ({
    from: "guardrails.config.json ship.preflight",
    shell,
  })),
];

describe("a hook's commands", () => {
  it("are found in every file that holds one, so an empty result cannot pass for a clean one", () => {
    expect(new Set(sources.map(({ from }) => from))).toEqual(
      new Set([
        ".githooks/pre-commit",
        ".githooks/pre-push",
        ...HOOK_SETTINGS,
        "guardrails.config.json ship.preflight",
      ]),
    );
  });

  it("run nothing heavy outside the gate lock", () => {
    const hits = sources.flatMap(({ from, shell }) =>
      unlocked(shell, packageJson.scripts).map(
        (command) => `${from}: ${command}`,
      ),
    );
    expect(hits).toEqual([]);
  });
});

describe("the scan", () => {
  const scripts = {
    pretest: "npm run stage",
    test: "vitest run",
    build: "vite build",
    stage: "tsx stage.ts",
    all: "npm run stage && npm test",
  };
  const LOCK = "node ./node_modules/guardrails-core/dist/cli.mjs lock --";

  it.each([
    "npm run build || exit 1",
    "npm test",
    "npm run all",
    "npx vitest run --project node",
    "npx --no-install playwright test",
    "npx stryker run --mutate src/a.ts",
    "sh -c 'npm run stage && npm test'",
    `${LOCK} npm run build; npm run build`,
  ])("reports %s", (shell) => {
    expect(unlocked(shell, scripts)).toHaveLength(1);
  });

  it.each([
    `${LOCK} npm test`,
    'node "$cli" lock -- npm test',
    `${LOCK} sh -c 'npm run build && npm test'`,
    "node ./node_modules/guardrails-core/dist/cli.mjs gate --mode=push",
    "npm run stage",
    "# npm test",
    'echo "run npm test first"',
  ])("lets through %s", (shell) => {
    expect(unlocked(shell, scripts)).toEqual([]);
  });
});
