/**
 * CI's screen tests are split over three runners (design 375), and
 * `ios/scripts/screen-part` says which runs what. The first two parts run the
 * suites they name and the last skips the ones it names, so each suite runs
 * once when the last names what the others do. What is checked is that it
 * does, and that the parts take about as long as each other by the times in
 * `suite-seconds.json`, which `ios/scripts/suite-seconds` writes from CI's logs.
 *
 * In the `node` project because it runs a shell.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

const UITESTS = "ios/UITests";
const PLAN = `${UITESTS}/TestPlans/Screens.xctestplan`;
const TIMES = `${UITESTS}/suite-seconds.json`;
const WORKFLOW = ".github/workflows/ios.yml";
const SUITE = /\bclass\s+(\w+)\s*:\s*XCTestCase\b/gu;

const targetSchema = z.object({ skippedTests: z.array(z.string()) });
const planSchema = z.object({ testTargets: z.array(targetSchema) });
const timesSchema = z.object({
  firstRunner: z.number(),
  suites: z.record(z.string(), z.number()),
});

function run(root: string, script: string, ...args: readonly string[]) {
  const { status, stdout, stderr } = spawnSync(
    "/bin/sh",
    [path.join(root, "ios/scripts", script), ...args],
    { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
  );
  return { status, stderr, lines: stdout.split("\n").filter(Boolean) };
}

function part(name: string, root = ".") {
  return run(root, "screen-part", name);
}

/**
The suites a part names, each after the flag that part gives xcodebuild.
*/
function named(name: string, flag: string, root = "."): readonly string[] {
  const { lines } = part(name, root);
  const prefix = `${flag}:DialedUITests/`;
  expect(lines.filter((line) => !line.startsWith(prefix))).toStrictEqual([]);
  return lines.map((line) => line.slice(prefix.length));
}

function suitesOf(file: string): readonly string[] {
  const suites = readFileSync(file, "utf8").matchAll(SUITE);
  return Array.from(suites, (match) => match[1] ?? "");
}

/**
Every suite the Screens plan runs.
*/
function screenSuites(): ReadonlySet<string> {
  const plan = planSchema.parse(JSON.parse(readFileSync(PLAN, "utf8")));
  const skipped = new Set(
    plan.testTargets.flatMap((target) => target.skippedTests),
  );
  const suites = globSync(`${UITESTS}/**/*.swift`)
    .filter((file) => !file.includes("/Scratch/"))
    .flatMap((file) => suitesOf(file));
  return new Set(suites.filter((suite) => !skipped.has(suite)));
}

describe("the three parts of CI's screen tests", () => {
  it("run every screen suite once between them", () => {
    const suites = screenSuites();
    const first = named("1", "-only-testing");
    const second = named("2", "-only-testing");
    const both = [...first, ...second];
    expect(both.filter((suite) => !suites.has(suite))).toStrictEqual([]);
    expect(new Set(both).size).toBe(both.length);
    expect(first).not.toStrictEqual([]);
    expect(second).not.toStrictEqual([]);
    expect(new Set(named("3", "-skip-testing"))).toStrictEqual(new Set(both));
  });

  it("take about as long as each other", () => {
    const times = timesSchema.parse(JSON.parse(readFileSync(TIMES, "utf8")));
    const longest = Math.max(...Object.values(times.suites));
    const seconds = (suites: readonly string[]) =>
      suites
        .map((suite) => times.suites[suite] ?? longest)
        .reduce((total, each) => total + each, 0);
    const skipped = new Set(named("3", "-skip-testing"));
    const totals = [
      times.firstRunner + seconds(named("1", "-only-testing")),
      seconds(named("2", "-only-testing")),
      seconds([...screenSuites()].filter((suite) => !skipped.has(suite))),
    ];
    expect(Math.min(...totals)).toBeGreaterThan(0.85 * Math.max(...totals));
  });

  it("are all run by ios.yml, and there is no fourth", () => {
    expect(readFileSync(WORKFLOW, "utf8")).toContain("|| '[1, 2, 3]')");
    expect(part("4").status).toBe(3);
  });
});

describe("the night's part, at the largest text size", () => {
  it("is every suite that checks a screen, and ios.yml runs it", () => {
    const suites = screenSuites();
    const checking = globSync(`${UITESTS}/**/*.swift`)
      .filter((file) => !/\/(?:Scratch|Support)\//u.test(file))
      .filter((file) => /\bcheckScreen\(/u.test(readFileSync(file, "utf8")))
      .flatMap((file) => suitesOf(file))
      .filter((suite) => suites.has(suite));
    const largest = named("largest", "-only-testing");
    expect(largest).not.toStrictEqual([]);
    expect(new Set(largest)).toStrictEqual(new Set(checking));
    expect(largest).toHaveLength(checking.length);
    expect(readFileSync(WORKFLOW, "utf8")).toContain(`'["largest"]'`);
  });
});

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

/**
A copy of the scripts over made-up suites, each with its number of tests.
*/
function tree(
  suites: Readonly<Record<string, number>>,
  times?: z.infer<typeof timesSchema>,
): string {
  const root = mkdtempSync(path.join(tmpdir(), "screen-part-"));
  roots.push(root);
  cpSync("ios/scripts", path.join(root, "ios/scripts"), { recursive: true });
  cpSync("ios/toolchain.env", path.join(root, "ios/toolchain.env"));
  mkdirSync(path.join(root, UITESTS, "TestPlans"), { recursive: true });
  writeFileSync(
    path.join(root, PLAN),
    JSON.stringify({ testTargets: [{ skippedTests: ["JourneyTests"] }] }),
  );
  const all = { ...suites, JourneyTests: 1 };
  for (const [suite, count] of Object.entries(all)) {
    const tests = Array.from(
      { length: count },
      (_, index) => `  func test${String(index)}() {}\n`,
    );
    writeFileSync(
      path.join(root, UITESTS, `${suite}.swift`),
      `final class ${suite}: XCTestCase {\n${tests.join("")}}\n`,
    );
  }
  if (times !== undefined)
    writeFileSync(path.join(root, TIMES), JSON.stringify(times));
  return root;
}

describe("how the screen suites are shared out", () => {
  const suites = { A: 1, B: 1, C: 1, D: 1, E: 1 };

  it("gives the longest first, each to the runner with the least so far", () => {
    const root = tree(suites, {
      firstRunner: 25,
      suites: { A: 10, B: 20, C: 30, D: 40, E: 50 },
    });
    // E to 2 (50), D to 3 (40), C to 1 (55), B to 3 (60), A to 2 (60).
    expect(named("1", "-only-testing", root)).toStrictEqual(["C"]);
    expect(named("2", "-only-testing", root)).toStrictEqual(["A", "E"]);
    expect(named("3", "-skip-testing", root)).toStrictEqual(["A", "C", "E"]);
  });

  it("counts a suite with no time as the longest", () => {
    const root = tree(suites, {
      firstRunner: 0,
      suites: { B: 20, C: 30, D: 40, E: 50 },
    });
    // A counts as 50: A to 1, E to 2, D to 3 (40), C to 3 (70), B to 1 (70).
    expect(named("1", "-only-testing", root)).toStrictEqual(["A", "B"]);
    expect(named("2", "-only-testing", root)).toStrictEqual(["E"]);
  });

  it("stops when there are no times", () => {
    expect(part("1", tree(suites))).toMatchObject({ status: 3, lines: [] });
  });
});

/**
A part's log: a line for each suite, and the total twice, as xcodebuild gives
it. The job took `beyond` seconds more than its tests.
*/
function log(
  root: string,
  name: string,
  beyond: number,
  suites: readonly (readonly [tests: number, seconds: number])[],
): string {
  const tests = suites.reduce((total, [count]) => total + count, 0);
  const seconds = suites.reduce((total, [, each]) => total + each, 0);
  const end = new Date(Date.UTC(2026, 0, 1) + (beyond + seconds) * 1000);
  const total = [tests, seconds] as const;
  const file = path.join(root, name);
  writeFileSync(
    file,
    [
      "2026-01-01T00:00:00.1234567Z Starting",
      ...[...suites, total, total].map(
        ([count, took]) =>
          `2026-01-01T00:00:01.0000000Z Executed ${String(count)} test${count === 1 ? "" : "s"}, with 0 failures (0 unexpected) in ${took.toFixed(3)} (9.999) seconds`,
      ),
      `${end.toISOString()} Done`,
      "",
    ].join("\n"),
  );
  return file;
}

describe("the times, taken from CI's logs", () => {
  const before = {
    firstRunner: 0,
    suites: { A: 10, B: 20, C: 30, D: 40, E: 50 },
  };
  // The old times share the suites out as E · A and D · B and C.
  const suites = { A: 2, B: 3, C: 4, D: 5, E: 1 };

  it("are written by suite, with what only the first runner does", () => {
    const root = tree(suites, before);
    const { status, stderr } = run(
      root,
      "suite-seconds",
      log(root, "1.log", 400, [[1, 70.4]]),
      log(root, "2.log", 100, [
        [2, 15.6],
        [5, 45],
      ]),
      log(root, "3.log", 200, [
        [3, 25],
        [4, 35],
      ]),
    );
    expect(stderr).toBe("");
    expect(status).toBe(0);
    const written: unknown = JSON.parse(
      readFileSync(path.join(root, TIMES), "utf8"),
    );
    expect(written).toStrictEqual({
      firstRunner: 250,
      suites: { A: 16, B: 25, C: 35, D: 45, E: 70 },
    });
  });

  it("are left as they were when a log is not this commit's", () => {
    const root = tree(suites, before);
    const { status, stderr } = run(
      root,
      "suite-seconds",
      log(root, "1.log", 0, [[1, 70]]),
      log(root, "2.log", 0, [
        [3, 15],
        [5, 45],
      ]),
      log(root, "3.log", 0, [
        [3, 25],
        [4, 35],
      ]),
    );
    expect(status).toBe(1);
    expect(stderr).toContain("A has 2 tests, and part 2 ran 3");
    expect(readFileSync(path.join(root, TIMES), "utf8")).toBe(
      JSON.stringify(before),
    );
  });
});
