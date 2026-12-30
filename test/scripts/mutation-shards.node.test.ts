/**
 * Which Mutation shards a PR runs (design 259): `scripts/mutation-shards/`.
 * The decisions run on a hand-built graph and hand-built coverage, so each
 * case shows the rule it is about; the last cases cruise this repository,
 * as CI does. The `node` project: dependency-cruiser and the TypeScript
 * compiler cannot load in workerd.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { IDependency } from "dependency-cruiser";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import {
  readCoverage,
  shardCoverage,
} from "../../scripts/mutation-shards/coverage";
import { isDocsOnly } from "../../scripts/mutation-shards/docs";
import { localImports, readGraph } from "../../scripts/mutation-shards/graph";
import {
  type Change,
  type Graph,
  isInScope,
  type ShardCoverage,
  keptShards,
  parseNameStatus,
  selectShards,
  shardsOf,
} from "../../scripts/mutation-shards/select";
import strykerConfig from "../../stryker.conf.json";

import { withoutGitEnv } from "./git-env";

const SHARDS = shardsOf([
  "src/lib/a.ts,src/lib/b.ts",
  "src/modules/x/**/*.ts,!src/modules/x/functions.ts",
  "src/modules/y/**/*.ts",
  "src/ui/**/*.tsx",
]);

/**
y's service imports x's door, which reaches lib/a; x's service reads env,
which no scope holds; x's functions.ts is negated, and a route wires it.
*/
const IMPORTS: Record<string, string[]> = {
  "src/lib/a.ts": [],
  "src/lib/b.ts": [],
  "src/env/index.ts": [],
  "src/modules/x/index.ts": ["src/modules/x/service.ts"],
  "src/modules/x/service.ts": ["src/lib/a.ts", "src/env/index.ts"],
  "src/modules/x/functions.ts": ["src/modules/x/service.ts"],
  "src/modules/y/service.ts": ["src/modules/x/index.ts"],
  "src/ui/Button.tsx": [],
  "src/routes/x.tsx": ["src/modules/x/functions.ts"],
  "src/lib/words.txt": [],
  "test/x/service.test.ts": ["src/modules/x/index.ts", "test/support.ts"],
  "test/lib/a.test.ts": ["src/lib/a.ts"],
  "test/ui/button.dom.test.tsx": ["src/ui/Button.tsx"],
  "test/y/service.test.ts": ["src/modules/y/service.ts"],
  "test/x/newer.test.ts": ["src/modules/x/service.ts"],
  "test/support.ts": [],
};

/**
What main's reports say covers each shard's mutants: x's service test
covers x and, through it, lib/a; y's mutants are covered by y's own test.
*/
const COVERAGE: Record<string, string[]> = {
  "lib/a (ts)": ["test/lib/a.test.ts", "test/x/service.test.ts"],
  "modules/x (ts)": ["test/x/service.test.ts"],
  "modules/y (ts)": ["test/y/service.test.ts"],
  "ui (tsx)": ["test/ui/button.dom.test.tsx"],
};

const GRAPH: Graph = new Map(Object.entries(IMPORTS));

/**
The same graph with these files' imports added or replaced.
*/
function graphWith(files: Record<string, string[]>): Graph {
  return new Map(Object.entries({ ...IMPORTS, ...files }));
}

/**
The test files main's reports know: every one but the newer test, which
main added after them.
*/
const KNOWN = new Set([
  "test/x/service.test.ts",
  "test/lib/a.test.ts",
  "test/ui/button.dom.test.tsx",
  "test/y/service.test.ts",
]);

function coverageOf(
  without: readonly string[] = [],
  statics: readonly string[] = [],
): Map<string, ShardCoverage> {
  return new Map(
    Object.entries(COVERAGE)
      .filter(([name]) => !without.includes(name))
      .map(([name, tests]) => [
        name,
        {
          tests: new Set(tests),
          known: KNOWN,
          hasStatic: statics.includes(name),
        },
      ]),
  );
}

function changed(...paths: string[]): Change[] {
  return paths.map((file) => ({ path: file, deleted: false }));
}

interface Inputs {
  readonly graph?: Graph;
  readonly coverage?: Map<string, ShardCoverage>;
}

function select(
  changes: readonly Change[],
  { graph = GRAPH, coverage = coverageOf() }: Inputs = {},
) {
  return selectShards(SHARDS, changes, graph, coverage);
}

function keptNames(changes: readonly Change[], inputs?: Inputs): string[] {
  return keptShards(SHARDS, select(changes, inputs)).map(({ name }) => name);
}

/**
The shards a change to one file keeps.
*/
function keptFor(file: string, inputs?: Inputs): string[] {
  return keptNames(changed(file), inputs);
}

describe("a PR's shards", () => {
  it("keep a changed file's own shard, and not the shards that import it", () => {
    expect(keptNames(changed("src/modules/x/service.ts"))).toStrictEqual([
      "modules/x (ts)",
    ]);
    expect(keptNames(changed("src/lib/a.ts"))).toStrictEqual(["lib/a (ts)"]);
  });

  it("keep, for a changed test, the shards whose report lists it as covering a mutant", () => {
    expect(keptNames(changed("test/x/service.test.ts"))).toStrictEqual([
      "lib/a (ts)",
      "modules/x (ts)",
    ]);
    expect(keptNames(changed("test/ui/button.dom.test.tsx"))).toStrictEqual([
      "ui (tsx)",
    ]);
  });

  it("keep, for a deleted test, the shards its tests covered", () => {
    expect(
      keptNames([{ path: "test/x/service.test.ts", deleted: true }]),
    ).toStrictEqual(["lib/a (ts)", "modules/x (ts)"]);
  });

  it("keep none for a test no report lists that imports no scope file", () => {
    expect(keptNames(changed("test/x/new.test.ts"))).toStrictEqual([]);
  });

  it("keep, for a changed file outside every scope, the shards of the files that import it", () => {
    expect(keptNames(changed("src/env/index.ts"))).toStrictEqual([
      "modules/x (ts)",
      "modules/y (ts)",
    ]);
  });

  it("say why each was kept", () => {
    const selection = select(changed("src/env/index.ts", "test/lib/a.test.ts"));
    expect(selection).toStrictEqual({
      kind: "some",
      kept: new Map([
        ["modules/x (ts)", "src/modules/x/service.ts imports src/env/index.ts"],
        ["modules/y (ts)", "src/modules/y/service.ts imports src/env/index.ts"],
        ["lib/a (ts)", "test/lib/a.test.ts covers its mutants"],
      ]),
    });
  });

  it("keep a shard whose report could not be found or read", () => {
    const selection = select(changed("docs/a.md"), {
      coverage: coverageOf(["ui (tsx)"]),
    });
    expect(selection).toStrictEqual({
      kind: "some",
      kept: new Map([["ui (tsx)", "no report to read"]]),
    });
  });

  it("keep none for a docs-only change, or a route nothing in a scope imports", () => {
    expect(
      keptNames(changed("docs/designs/259-x.md", "README.md", ".claude/a.md")),
    ).toStrictEqual([]);
    expect(keptNames(changed("src/routes/x.tsx"))).toStrictEqual([]);
    expect(keptNames(changed("e2e/transcripts/x.txt"))).toStrictEqual([]);
  });

  it("keep none for a workflow that runs no Stryker (design 376)", () => {
    expect(
      keptNames(
        changed(
          ".github/workflows/ci.yml",
          ".github/workflows/guardrails.yml",
          ".github/dependabot.yml",
        ),
      ),
    ).toStrictEqual([]);
  });

  it("keep none for a dependency bump the reports were measured under (design 400)", () => {
    expect(
      keptNames(changed("package.json", "package-lock.json")),
    ).toStrictEqual([]);
    expect(
      keptNames(changed("package-lock.json", "src/lib/a.ts")),
    ).toStrictEqual(["lib/a (ts)"]);
  });

  it("keep every shard for a bump that leaves no report to read", () => {
    const names = SHARDS.map((shard) => shard.name);
    const selection = select(changed("package-lock.json"), {
      coverage: coverageOf(names),
    });
    expect(selection).toStrictEqual({
      kind: "some",
      kept: new Map(names.map((name) => [name, "no report to read"])),
    });
  });

  it("keep a deleted file's own shard, and only that", () => {
    expect(
      keptNames([{ path: "src/modules/x/service.ts", deleted: true }]),
    ).toStrictEqual(["modules/x (ts)"]);
    expect(
      keptNames([{ path: "src/env/gone.ts", deleted: true }]),
    ).toStrictEqual([]);
  });

  it("keep, when the diff also holds a file nothing is known of, the shards the rest is known to affect", () => {
    for (const unsure of [
      "test/unknown.ts",
      "test/fixtures/sample-photo.bin",
      "src/styles.css",
      "scripts/new.ts",
      "public/mediapipe/x.wasm",
    ]) {
      expect(keptFor(unsure), unsure).toStrictEqual([]);
      expect(keptNames(changed(unsure, "src/lib/a.ts")), unsure).toStrictEqual([
        "lib/a (ts)",
      ]);
    }
    expect(
      keptNames([
        { path: "test/support-gone.ts", deleted: true },
        ...changed("src/lib/a.ts"),
      ]),
    ).toStrictEqual(["lib/a (ts)"]);
  });
});

describe("a shard with a static mutant (design 360)", () => {
  const STATIC = coverageOf([], ["lib/a (ts)"]);

  it("is kept for a changed test that imports one of its files, through any chain", () => {
    expect(
      keptNames(changed("test/y/service.test.ts"), { coverage: STATIC }),
    ).toStrictEqual(["lib/a (ts)", "modules/y (ts)"]);
  });

  it("is not kept for that test when it has no static mutant", () => {
    expect(keptNames(changed("test/y/service.test.ts"))).toStrictEqual([
      "modules/y (ts)",
    ]);
  });

  it("is not kept for a test that reaches none of its files", () => {
    expect(
      keptNames(changed("test/ui/button.dom.test.tsx"), { coverage: STATIC }),
    ).toStrictEqual(["ui (tsx)"]);
  });

  it("is not kept for a deleted test, unless its report lists the test", () => {
    const button = "test/ui/button.dom.test.tsx";
    expect(
      keptNames([{ path: button, deleted: true }], { coverage: STATIC }),
    ).toStrictEqual(["ui (tsx)"]);
  });

  it("says why", () => {
    expect(
      select(changed("test/y/service.test.ts"), { coverage: STATIC }),
    ).toStrictEqual({
      kind: "some",
      kept: new Map([
        [
          "lib/a (ts)",
          "test/y/service.test.ts imports its files, and it has a static mutant",
        ],
        ["modules/y (ts)", "test/y/service.test.ts covers its mutants"],
      ]),
    });
  });
});

describe("a changed test main's reports do not know (design 360)", () => {
  it("keeps the shards its imports reach, and no others", () => {
    expect(keptNames(changed("test/x/newer.test.ts"))).toStrictEqual([
      "lib/a (ts)",
      "modules/x (ts)",
    ]);
  });

  it("says why", () => {
    expect(select(changed("test/x/newer.test.ts"))).toStrictEqual({
      kind: "some",
      kept: new Map([
        [
          "lib/a (ts)",
          "test/x/newer.test.ts imports its files, and its report does not know it",
        ],
        [
          "modules/x (ts)",
          "test/x/newer.test.ts imports its files, and its report does not know it",
        ],
      ]),
    });
  });
});

describe("a changed test helper (design 465)", () => {
  /**
  y's service test imports a helper that imports a second one; a script in
  no scope imports that second one too.
  */
  const imports = {
    ...IMPORTS,
    "test/y/rows.ts": ["test/y/clock.ts"],
    "test/y/clock.ts": [],
    "test/y/service.test.ts": ["src/modules/y/service.ts", "test/y/rows.ts"],
    "scripts/report.ts": ["test/y/clock.ts"],
    "test/scripts/report.node.test.ts": [],
  };
  const graph = graphWith(imports);

  it("keeps the shards of the tests that import it, through any chain, and no others", () => {
    for (const helper of ["test/y/rows.ts", "test/y/clock.ts"]) {
      expect(keptFor(helper, { graph })).toStrictEqual(["modules/y (ts)"]);
    }
  });

  it("says which test, and which helper", () => {
    expect(select(changed("test/support.ts"))).toStrictEqual({
      kind: "some",
      kept: new Map([
        [
          "lib/a (ts)",
          "test/x/service.test.ts, which imports test/support.ts, covers its mutants",
        ],
        [
          "modules/x (ts)",
          "test/x/service.test.ts, which imports test/support.ts, covers its mutants",
        ],
      ]),
    });
  });

  it("keeps a static shard those tests reach, as a changed test does", () => {
    expect(
      keptFor("test/y/rows.ts", {
        graph,
        coverage: coverageOf([], ["lib/a (ts)", "ui (tsx)"]),
      }),
    ).toStrictEqual(["lib/a (ts)", "modules/y (ts)"]);
  });

  it("keeps none when only tests no shard runs import it", () => {
    const script = {
      ...imports,
      "test/scripts/machine.ts": [],
      "test/scripts/report.node.test.ts": ["test/scripts/machine.ts"],
    };
    expect(
      keptFor("test/scripts/machine.ts", {
        graph: graphWith(script),
      }),
    ).toStrictEqual([]);
  });

  it("keeps the shard of a scope file that imports it", () => {
    const inScope = {
      ...imports,
      "src/ui/Button.tsx": ["test/scripts/machine.ts"],
      "test/scripts/machine.ts": [],
    };
    expect(
      select(changed("test/scripts/machine.ts"), {
        graph: graphWith(inScope),
      }),
    ).toStrictEqual({
      kind: "some",
      kept: new Map([
        ["ui (tsx)", "src/ui/Button.tsx imports test/scripts/machine.ts"],
      ]),
    });
  });

  it("is asked of a fixture a test imports", () => {
    const rows = "test/fixtures/rows.json";
    const imported = graphWith({
      [rows]: [],
      "test/lib/a.test.ts": ["src/lib/a.ts", rows],
    });
    expect(keptFor(rows, { graph: imported })).toStrictEqual(["lib/a (ts)"]);
  });
});

describe("changed code of the acceptance suite (design 465)", () => {
  const DRIVER = "acceptance/drivers/http.ts";
  const HOST = "acceptance/hosts/http/feed.host.ts";
  const imports = {
    ...IMPORTS,
    [DRIVER]: [],
    [HOST]: [DRIVER],
    "acceptance/dsl/steps.ts": [],
    "test/y/service.test.ts": ["src/modules/y/service.ts", DRIVER],
  };
  const graph = graphWith(imports);

  it("keeps the shards of the tests that import it", () => {
    expect(keptFor(DRIVER, { graph })).toStrictEqual(["modules/y (ts)"]);
  });

  it("keeps none for a host, which Stryker's run leaves out", () => {
    expect(keptFor(HOST, { graph })).toStrictEqual([]);
  });

  it("keeps a mutated file's own shard, and none for its docs", () => {
    const shards = shardsOf(["acceptance/dsl/steps.ts", "src/lib/a.ts"]);
    const kept = (file: string) =>
      keptShards(
        shards,
        selectShards(shards, changed(file), graph, coverageOf()),
      ).map((shard) => shard.name);
    const unread = "acceptance/dsl/steps (ts)";
    expect(kept("acceptance/dsl/steps.ts")).toStrictEqual([unread]);
    expect(keptFor("acceptance/README.md", { graph })).toStrictEqual([]);
  });
});

describe("a changed file outside src/ that no shard mutates (designs 465, 478)", () => {
  const RULE = "eslint/rule.ts";
  const imports = {
    ...IMPORTS,
    [RULE]: [],
    "scripts/unused.ts": [],
    "src/db/schema.ts": [],
    "test/y/service.test.ts": [
      "src/modules/y/service.ts",
      RULE,
      "src/db/schema.ts",
    ],
  };
  const graph = graphWith(imports);

  it("keeps the shards of the tests that load it", () => {
    expect(keptFor(RULE, { graph })).toStrictEqual(["modules/y (ts)"]);
  });

  it("keeps the shards of the tests that import a data file", () => {
    const contract = "openapi/v1.json";
    expect(
      keptFor(contract, {
        graph: graphWith({
          [contract]: [],
          "test/y/service.test.ts": [contract],
        }),
      }),
    ).toStrictEqual(["modules/y (ts)"]);
  });

  it("keeps none when no test loads it", () => {
    expect(keptFor("scripts/unused.ts", { graph })).toStrictEqual([]);
  });

  it("keeps none for a file of src/, which nearly every test loads: main's run measures it", () => {
    expect(keptFor("src/db/schema.ts", { graph })).toStrictEqual([]);
  });
});

describe("a docs-only PR (design 360)", () => {
  // x's service reads the terms with `?raw`.
  const graph = graphWith({
    "src/modules/x/terms.ts": ["docs/legal/terms.md"],
  });

  function isSkipped(...paths: string[]): boolean {
    return isDocsOnly(changed(...paths), graph);
  }

  it("skips a doc nothing imports, and a .md outside src and test", () => {
    expect(isSkipped("docs/designs/360-x.md")).toBe(true);
    expect(isSkipped("README.md", ".claude/skills/a/SKILL.md")).toBe(true);
    expect(
      isDocsOnly([{ path: "docs/designs/359-x.md", deleted: true }], graph),
    ).toBe(true);
  });

  it("runs for a doc an import reads (?raw)", () => {
    expect(isSkipped("docs/legal/terms.md")).toBe(false);
  });

  it("runs for design/, which tests read, and for a .md under src or test", () => {
    expect(isSkipped("design/tokens.js")).toBe(false);
    expect(isSkipped("design/notes.md")).toBe(false);
    expect(isSkipped("src/lib/notes.md")).toBe(false);
    expect(isSkipped("test/notes.md")).toBe(false);
  });

  it("runs when a doc comes with anything else, and for an empty diff", () => {
    expect(isSkipped("docs/designs/360-x.md", "src/lib/a.ts")).toBe(false);
    expect(isSkipped("docs/designs/360-x.md", "docs/a.json")).toBe(true);
    expect(isSkipped()).toBe(false);
  });
});

describe("every shard runs (design 478)", () => {
  it.each([
    ["Stryker's settings", "stryker.conf.json"],
    ["vitest's settings", "vitest.config.ts"],
    ["the workflow that runs Stryker", ".github/workflows/mutation.yml"],
    ["an action it could call", ".github/actions/setup/action.yml"],
    ["the compiler's options", "tsconfig.json"],
    ["the test Worker's bindings", "test/wrangler.test.jsonc"],
    ["the workers' setup file", "test/apply-migrations.ts"],
    ["the DOM's setup file", "test/dom-setup.ts"],
    ["the node tests' setup file", "test/node-setup.ts"],
    ["a migration", "src/db/migrations/core/0001_x.sql"],
  ])("when the diff changes %s", (_, file) => {
    expect(select(changed("docs/a.md", file))).toStrictEqual({
      kind: "all",
      reason: `${file} can change every shard's verdicts`,
    });
    expect(select([{ path: file, deleted: true }]).kind).toBe("all");
  });

  it("when the diff changes a helper a setup file imports, through any chain, but not a file of src/", () => {
    const graph = graphWith({
      "test/apply-migrations.ts": ["test/platform/a.ts", "src/env/index.ts"],
      "test/platform/a.ts": ["test/platform/b.ts"],
      "test/platform/b.ts": [],
      // A test that imports it too does not narrow it.
      "test/lib/a.test.ts": ["src/lib/a.ts", "test/platform/b.ts"],
    });
    for (const file of ["test/platform/a.ts", "test/platform/b.ts"]) {
      expect(select(changed(file), { graph })).toStrictEqual({
        kind: "all",
        reason: `${file} can change every shard's verdicts`,
      });
    }
    expect(keptFor("src/env/index.ts", { graph })).toStrictEqual([
      "modules/x (ts)",
      "modules/y (ts)",
    ]);
  });

  it("for nothing else that looks like one of them, the picker's own files included", () => {
    for (const file of [
      "scripts/mutation-shards.ts",
      "scripts/mutation-shards/select.ts",
      "scripts/main-mutation-reports.sh",
      "vite.config.ts",
      "wrangler.jsonc",
      ".npmrc",
      "docs/stryker.conf.json",
      "ios/tsconfig.json",
      "test/platform/dom-setup.ts",
      "src/db/schema.ts",
    ]) {
      expect(select(changed(file)), file).toStrictEqual({
        kind: "some",
        kept: new Map(),
      });
    }
  });

  it("in the order stryker.conf.json lists them", () => {
    expect(
      keptShards(SHARDS, { kind: "all", reason: "package.json" }),
    ).toStrictEqual(SHARDS);
  });
});

describe("main's report for a shard", () => {
  const report = {
    files: {
      "src/a.ts": {
        mutants: [
          { coveredBy: ["0", "1"], killedBy: ["0"] },
          { killedBy: ["2"] },
          { coveredBy: ["9"] },
          {},
        ],
      },
    },
    testFiles: {
      "test/a.test.ts": { tests: [{ id: "0" }, { id: "1" }] },
      "test/b.test.ts": { tests: [{ id: "2" }] },
      "test/c.test.ts": { tests: [{ id: "3" }] },
    },
  };
  const known = new Set(["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"]);
  const read = {
    tests: new Set(["test/a.test.ts", "test/b.test.ts"]),
    known,
    hasStatic: false,
  };

  it("names the test files any of whose tests cover or kill a mutant, and every test file it knows", () => {
    expect(shardCoverage(report)).toStrictEqual(read);
  });

  it("says whether a mutant is static, by Stryker's own flag", () => {
    const withStatic = {
      ...report,
      files: {
        "src/a.ts": { mutants: [{ static: false }, { static: true }] },
      },
    };
    expect(shardCoverage(withStatic)).toStrictEqual({
      tests: new Set(),
      known,
      hasStatic: true,
    });
    expect(
      shardCoverage({
        ...report,
        files: { "src/a.ts": { mutants: [{ static: false }] } },
      }),
    ).toStrictEqual({ tests: new Set(), known, hasStatic: false });
  });

  it("is not read when it is not a report", () => {
    expect(shardCoverage({ files: {} })).toBeUndefined();
    expect(shardCoverage("text")).toBeUndefined();
  });

  it("is read from its slug's folder; one missing or broken leaves its shard out", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "mutation-reports-"));
    try {
      const [a, x, y] = SHARDS;
      const write = (slug: string, text: string) => {
        mkdirSync(path.join(directory, slug));
        writeFileSync(
          path.join(directory, slug, "stryker-incremental.json"),
          text,
        );
      };
      write(a?.slug ?? "", JSON.stringify(report));
      write(x?.slug ?? "", "{ not json");
      write(y?.slug ?? "", JSON.stringify({ files: [] }));
      expect(readCoverage(directory, SHARDS)).toStrictEqual(
        new Map([["lib/a (ts)", read]]),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("a shard's scope", () => {
  it("is its positive paths, less its negations", () => {
    const [, x] = SHARDS;
    expect(x && isInScope(x, "src/modules/x/deep/file.ts")).toBe(true);
    expect(x && isInScope(x, "src/modules/x/functions.ts")).toBe(false);
    expect(x && isInScope(x, "src/modules/x/a.tsx")).toBe(false);
  });
});

describe("the shards' names and slugs", () => {
  it("are the job and artifact names Mutation has always used", () => {
    const shards = shardsOf(strykerConfig.mutate);
    expect(shards.map((shard) => shard.mutate)).toStrictEqual(
      strykerConfig.mutate,
    );
    const names = shards.map(({ name, slug }) => `${name} | ${slug}`);
    expect(names).toEqual(
      expect.arrayContaining([
        "lib/contracts/garments (ts) | lib-contracts-garments-ts",
        "lib/sql (ts) | lib-sql-ts",
        "ui (tsx) | ui-tsx",
        "modules/safety (tsx) | modules-safety-tsx",
        "modules/closet/tap-list-data (ts) | modules-closet-tap-list-data-ts",
        "e2e/audit/shot-plan (ts) | e2e-audit-shot-plan-ts",
      ]),
    );
  });
});

describe("git's name-status records", () => {
  it("read as NUL-separated status and path pairs, a D as deleted", () => {
    expect(
      parseNameStatus(
        'M\0src/a.ts\0D\0test/b.test.ts\0A\0docs/c.md\0T\0src/café "x".ts\0',
      ),
    ).toStrictEqual([
      { path: "src/a.ts", deleted: false },
      { path: "test/b.test.ts", deleted: true },
      { path: "docs/c.md", deleted: false },
      { path: 'src/café "x".ts', deleted: false },
    ]);
    expect(parseNameStatus("")).toStrictEqual([]);
  });

  it("are refused when they are not -z output", () => {
    expect(() => parseNameStatus("M\tsrc/a.ts\n")).toThrow(
      "git diff -z output does not end in NUL",
    );
    expect(() => parseNameStatus("M\tsrc/a.ts\0")).toThrow(
      'git diff -z status "M\tsrc/a.ts" is not one git prints',
    );
    expect(() => parseNameStatus("R100\0src/a.ts\0src/b.ts\0")).toThrow(
      'git diff -z status "R100" is not one git prints',
    );
    expect(() => parseNameStatus("M\0src/a.ts\0D\0")).toThrow(
      'git diff -z record "D" has no path',
    );
  });
});

describe("a path git would print quoted, read raw", () => {
  it("keeps its own shard", () => {
    const file = "src/modules/x/café.ts";
    const graph = graphWith({ [file]: [] });
    expect(keptNames(changed(file), { graph })).toStrictEqual([
      "modules/x (ts)",
    ]);
  });
});

const CRUISE_MS = 120_000;
/**
The CLI reads the whole repository's graph: about a minute on a busy
machine. A test's own limit is longer, so a stuck child is what ends it.
*/
const CLI_MS = 240_000;

/**
A dependency as dependency-cruiser reports one, with every field it types.
Only the module, what it resolved to and whether it did vary here; the rest
are the values of a plain import.
*/
function dependencyOf(
  module: string,
  resolved: string,
  isResolved: boolean,
): IDependency {
  return {
    circular: false,
    coreModule: false,
    couldNotResolve: !isResolved,
    dependencyTypes: [],
    dynamic: false,
    exoticallyRequired: false,
    followable: isResolved,
    instability: 0,
    module,
    moduleSystem: "es6",
    mimeType: "",
    protocol: "file:",
    resolved,
    valid: true,
  };
}

describe("a file's imports as the resolver gives them", () => {
  it("are its local files, without the packages or what did not resolve", () => {
    expect(
      localImports({
        dependencies: [
          dependencyOf("./a", "src/a.ts", true),
          dependencyOf("zod", "node_modules/zod/index.js", true),
          dependencyOf("./gone", "./gone", false),
          dependencyOf("cloudflare:workers", "cloudflare:workers", false),
        ],
      }),
    ).toStrictEqual(["src/a.ts"]);
  });
});

describe("this repository's graph", () => {
  // Reading it takes 7 s on a quiet machine and 36 s on a busy one, so these
  // tests share one read. Each mode of the script then reads its own, once.
  let graph: Graph;
  beforeAll(async () => {
    graph = await readGraph();
  }, CRUISE_MS);

  it(
    "resolves aliases, leaves packages out, and holds the files the picker asks of",
    () => {
      expect(graph.get("src/lib/contracts.ts")).toEqual(
        expect.arrayContaining(["src/lib/contracts/garments.ts"]),
      );
      const imported = [...graph].flatMap(([, files]) => files);
      expect(
        imported.filter((file) => file.startsWith("node_modules/")),
      ).toStrictEqual([]);
      const files = [...graph].map(([file]) => file);
      for (const folder of ["src", "test", "e2e", "scripts", "acceptance"]) {
        expect(
          files.some((file) => file.startsWith(`${folder}/`)),
          folder,
        ).toBe(true);
      }
      // The setup files vitest's config names, and the helpers they import.
      const config = readFileSync(path.resolve("vitest.config.ts"), "utf8");
      const setup = Array.from(
        config.matchAll(/setupFiles: \["([^"]+)"\]/gu),
        ([, file = ""]) => file,
      );
      expect(new Set(setup).size).toBe(3);
      for (const file of [
        ...setup,
        "test/platform/refuse-network.ts",
        "test/platform/strict-r2.ts",
      ]) {
        expect(select(changed(file), { graph }).kind, file).toBe("all");
      }
    },
    CRUISE_MS,
  );

  it(
    "keeps, through the CLI, a changed file's shard when every other report lists nothing",
    () => {
      const directory = mkdtempSync(path.join(tmpdir(), "mutation-shards-"));
      try {
        const changes = path.join(directory, "changes.txt");
        writeFileSync(changes, "M\0src/modules/weather/index.ts\0");
        const reports = path.join(directory, "reports");
        for (const { slug } of shardsOf(strykerConfig.mutate)) {
          mkdirSync(path.join(reports, slug), { recursive: true });
          writeFileSync(
            path.join(reports, slug, "stryker-incremental.json"),
            JSON.stringify({ files: {}, testFiles: {} }),
          );
        }
        const run = spawnSync(
          path.resolve("node_modules/.bin/tsx"),
          ["scripts/mutation-shards.ts", changes, reports],
          {
            encoding: "utf8",
            env: withoutGitEnv(process.env),
            timeout: CLI_MS,
            killSignal: "SIGKILL",
          },
        );
        expect(run.status).toBe(0);
        const names = z
          .array(z.object({ name: z.string() }))
          .parse(JSON.parse(run.stdout))
          .map((shard) => shard.name);
        expect(names).toStrictEqual(["modules/weather (ts)"]);
        expect(run.stderr).toContain(
          "modules/weather (ts): src/modules/weather/index.ts changed",
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    CLI_MS + CRUISE_MS,
  );

  it("calls a design doc docs-only, and not the terms, which code imports", () => {
    expect(
      isDocsOnly(changed("docs/designs/360-mutation-shard-skip.md"), graph),
    ).toBe(true);
    expect(isDocsOnly(changed("docs/legal/terms.md"), graph)).toBe(false);
  });

  it(
    "answers --docs-only, through the CLI, from this repository's imports",
    () => {
      const directory = mkdtempSync(path.join(tmpdir(), "mutation-shards-"));
      try {
        const changes = path.join(directory, "changes.txt");
        writeFileSync(changes, "M\0docs/legal/terms.md\0");
        const run = spawnSync(
          path.resolve("node_modules/.bin/tsx"),
          ["scripts/mutation-shards.ts", "--docs-only", changes],
          {
            encoding: "utf8",
            env: withoutGitEnv(process.env),
            timeout: CLI_MS,
            killSignal: "SIGKILL",
          },
        );
        expect(run.status).toBe(0);
        expect(run.stdout.trim()).toBe("false");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    CLI_MS + CRUISE_MS,
  );

  it("prints every shard when given no changes, as a push to main is", () => {
    const run = spawnSync(
      path.resolve("node_modules/.bin/tsx"),
      ["scripts/mutation-shards.ts"],
      { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
    );
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toStrictEqual(
      shardsOf(strykerConfig.mutate),
    );
  });
});
