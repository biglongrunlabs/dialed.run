/**
 * Whether main's full Mutation run has anything to measure
 * (`scripts/main-mutation-due.sh`, #2370, design 473). Each case is a real
 * git history: main is A (measured), then L (a lockfile change), then S (a
 * source file), then C (vitest's config). A stub `gh` answers for the runs
 * and their reports, and a stub `node` writes this checkout's fingerprint.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  readGraph,
  readPathLiterals,
} from "../../scripts/mutation-shards/graph";
import { namedPaths } from "../../scripts/mutation-shards/literals";
import { selectShards, shardsOf } from "../../scripts/mutation-shards/select";
import strykerConfig from "../../stryker.conf.json";
import { withoutGitEnv } from "./git-env";
import { FAILS, runStep } from "./workflow-step";

const GIT = "/usr/bin/git";
const WORKFLOW = ".github/workflows/mutation.yml";
const LOCKFILE = "package-lock.json";
const DEPS = "digest-1";
const FINGERPRINT = '{"stryker":"1"}\n';
const DAY_MS = 86_400_000;

/**
Reading the whole import graph takes about 20 s alone, and more beside a gate.
*/
const CRUISE_MS = 240_000;

const root = mkdtempSync(path.join(tmpdir(), "mutation-due-"));

function git(...args: string[]): string {
  return execFileSync(GIT, args, {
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
}

function commitFile(file: string, text: string): string {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
  git("add", "--", file);
  git("commit", "--quiet", "-m", file);
  return git("rev-parse", "HEAD");
}

const sha = (() => {
  git("init", "--quiet", "--initial-branch=main");
  for (const file of [
    "scripts/main-mutation-runs.sh",
    "scripts/main-mutation-due.sh",
    WORKFLOW,
  ]) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    copyFileSync(path.resolve(file), path.join(root, file));
    git("add", "--", file);
  }
  git("commit", "--quiet", "-m", "the scripts");
  return {
    measured: commitFile("src/a.ts", "A\n"),
    lockfile: commitFile(LOCKFILE, "L\n"),
    source: commitFile("src/a.ts", "S\n"),
    config: commitFile("vitest.config.ts", "C\n"),
  };
})();

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Artifact {
  readonly name: string;
  readonly expired: boolean;
  readonly expires_at: string;
}

function report(days: number, name = "stryker-incremental-lib-ts"): Artifact {
  // As the API writes it, with no milliseconds.
  const at = new Date(Date.now() + days * DAY_MS).toISOString();
  return { name, expired: days < 0, expires_at: `${at.slice(0, 19)}Z` };
}

interface Run {
  readonly id: number;
  readonly commit: string;
  readonly conclusion?: string;
  readonly artifacts?: readonly Artifact[];
}

/**
What `gh` answers for these runs of main's, newest first.
*/
function answersFor(...runs: readonly Run[]): Record<string, unknown> {
  const answers: Record<string, unknown> = {
    "run list": runs.map(({ id, commit, conclusion = "success" }) => ({
      databaseId: id,
      headSha: commit,
      event: "schedule",
      conclusion,
    })),
  };
  for (const { id, commit, conclusion = "success", artifacts } of runs) {
    const api = `repos/owner/repo/actions/runs/${String(id)}`;
    answers[api] = { head_sha: commit, conclusion };
    answers[`${api}/artifacts?per_page=100`] = {
      artifacts: artifacts ?? [report(6)],
    };
    answers[`run download ${String(id)}`] = {
      files: {
        "stryker-deps.txt": `${DEPS}\n`,
        "stryker-incremental.fingerprint.json": FINGERPRINT,
      },
    };
  }
  return answers;
}

function ask(
  event: string,
  head: string,
  routes: Record<string, unknown>,
  { digest = DEPS, fingerprint = FINGERPRINT } = {},
) {
  git("checkout", "--quiet", head);
  const run = runStep(`sh scripts/main-mutation-due.sh ${event} ${digest}\n`, {
    cwd: root,
    routes,
    commands: {
      node: `[ -n "$PRINT" ] || exit 1\nprintf '%s' "$PRINT" >"$OUT"\necho "$OUT"\n`,
    },
    env: {
      GH_REPO: "owner/repo",
      PRINT: fingerprint,
      OUT: path.join(root, ".git/here.json"),
    },
  });
  expect(run.status, run.stderr).toBe(0);
  return { said: run.stdout.trim(), calls: run.calls };
}

describe("a night on main", () => {
  it("skips when main has not moved since a green run", () => {
    const runs = answersFor({ id: 7, commit: sha.measured });
    expect(ask("schedule", sha.measured, runs).said).toBe(
      "skip: main has not moved since run 7 measured it green",
    );
  });

  it("still skips behind a night that skipped, which left no report", () => {
    const runs = answersFor(
      { id: 8, commit: sha.measured, artifacts: [] },
      { id: 7, commit: sha.measured },
    );
    expect(ask("schedule", sha.measured, runs).said).toContain("skip: ");
  });

  it("measures when main has moved", () => {
    const runs = answersFor({ id: 7, commit: sha.measured });
    expect(ask("schedule", sha.source, runs).said).toBe(
      `due: main has moved since run 7 measured ${sha.measured}`,
    );
  });

  it("measures again when the newest run on this commit was red, whatever came before it", () => {
    const runs = answersFor(
      { id: 8, commit: sha.measured, conclusion: "failure" },
      { id: 7, commit: sha.measured },
    );
    expect(ask("schedule", sha.measured, runs).said).toBe(
      "due: run 8 on this commit was not green",
    );
  });

  it("measures a main that stands still before one of its reports expires, which would leave every PR cold", () => {
    const runs = answersFor({
      id: 7,
      commit: sha.measured,
      artifacts: [report(6), report(1.5, "stryker-incremental-ui-tsx")],
    });
    expect(ask("schedule", sha.measured, runs).said).toBe(
      "due: run 7's reports expire within two days",
    );
  });

  it("measures when no run has a report left", () => {
    const runs = answersFor({
      id: 7,
      commit: sha.measured,
      artifacts: [report(-1), report(6, "something-else")],
    });
    expect(ask("schedule", sha.measured, runs).said).toBe(
      "due: no finished run in main's history has a report left",
    );
  });
});

describe("a merge that changed one of the listed paths", () => {
  const runs = answersFor({ id: 7, commit: sha.measured });

  it("skips when only the lockfile changed, and in nothing a seed is matched by", () => {
    const { said, calls } = ask("push", sha.source, runs);
    expect(said).toBe(
      "skip: this merge changed no dependency the tests can feel since run 7",
    );
    expect(calls.at(-1)).toMatch(
      /^run download 7 --name stryker-incremental-lib-ts --dir /u,
    );
  });

  it("measures when the digest a PR's shard asks for moved", () => {
    const { said } = ask("push", sha.lockfile, runs, { digest: "digest-2" });
    expect(said).toBe(
      "due: a dependency the tests can feel changed since run 7",
    );
  });

  it("measures when the fingerprint a local gate's seed is matched by moved", () => {
    const { said } = ask("push", sha.lockfile, runs, {
      fingerprint: '{"stryker":"2"}\n',
    });
    expect(said).toBe(
      "due: what a local gate's seed is matched by changed since run 7",
    );
  });

  it("measures when another listed path changed since main was measured, even in an earlier merge", () => {
    expect(ask("push", sha.config, runs).said).toBe(
      "due: vitest.config.ts changed since run 7",
    );
  });
});

describe("a doubt measures", () => {
  const good = answersFor({ id: 7, commit: sha.measured });
  const api = "repos/owner/repo/actions/runs/7";

  it.each([
    ["the runs", { "run list": FAILS }, "main's runs could not be listed"],
    [
      "a run's reports",
      { [`${api}/artifacts?per_page=100`]: "{}" },
      "run 7's reports could not be listed",
    ],
    ["the run", { [api]: "not json" }, "run 7 could not be read"],
    [
      "the report",
      { "run download 7": FAILS },
      "run 7's report could not be downloaded",
    ],
  ])("when GitHub would not hand over %s", (_, broken, why) => {
    const { said } = ask("push", sha.lockfile, { ...good, ...broken });
    expect(said).toBe(`due: ${why}`);
  });

  it("when the fingerprint could not be written", () => {
    const { said } = ask("push", sha.lockfile, good, { fingerprint: "" });
    expect(said).toBe("due: this commit's fingerprint could not be written");
  });

  it("when a person started it, asking GitHub nothing", () => {
    const { said, calls } = ask("workflow_dispatch", sha.measured, good);
    expect(said).toBe(
      "due: a run started by workflow_dispatch always measures",
    );
    expect(calls).toStrictEqual([]);
  });
});

describe("the paths a merge starts main's run for", () => {
  const workflow = readFileSync(path.resolve(WORKFLOW), "utf8");
  const [, block = ""] =
    /\n {4}paths:\n((?: {6}- "[^"\n]+"\n)+)/u.exec(workflow) ?? [];
  const paths = Array.from(block.matchAll(/"([^"\n]+)"/gu), ([, file]) => file);

  it("are whole paths of files that exist, as the check reads them", () => {
    expect(paths.length).toBeGreaterThan(0);
    for (const file of paths) {
      expect(file).toMatch(/^[\w./-]+$/u);
      expect(existsSync(path.resolve(file ?? "")), file).toBe(true);
    }
  });

  it("hold every file vitest's config names, and the config of both tools", () => {
    const config = readFileSync(path.resolve("vitest.config.ts"), "utf8");
    const named = [
      ...config.matchAll(/setupFiles: \[([^\]]*)\]/gu),
      ...config.matchAll(/configPath: ("[^"]+")/gu),
    ].flatMap(([, list = ""]) =>
      Array.from(list.matchAll(/"(?:\.\/)?([^"]+)"/gu), ([, file]) => file),
    );
    expect(named.length).toBeGreaterThanOrEqual(3);
    expect(paths).toEqual(
      expect.arrayContaining([
        ...named,
        WORKFLOW,
        LOCKFILE,
        "stryker.conf.json",
        "vitest.config.ts",
      ]),
    );
  });

  it(
    "each keep every shard on a PR too, but for the lockfile, which the digest answers for",
    async () => {
      const shards = shardsOf(strykerConfig.mutate);
      const graph = await readGraph();
      const named = namedPaths(readPathLiterals(graph));
      const coverage = new Map(
        shards.map(({ name }) => [
          name,
          {
            tests: new Set<string>(),
            known: new Set<string>(),
            hasStatic: false,
          },
        ]),
      );
      const partial = paths.filter(
        (file = "") =>
          selectShards(
            shards,
            [{ path: file, deleted: false }],
            graph,
            coverage,
            named,
          ).kind !== "all",
      );
      expect(partial).toStrictEqual([LOCKFILE]);
    },
    CRUISE_MS,
  );
});
