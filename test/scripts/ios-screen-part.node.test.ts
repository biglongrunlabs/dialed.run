/**
 * CI's screen tests are split over three runners (design 375), and
 * `ios/scripts/screen-part` says which runs what. The first two parts run the
 * suites they name and the last skips the ones it names, so each suite runs
 * once when the last names what the others do. What is checked is that it
 * does, and that each part has a third of the screen suites in the tree.
 *
 * In the `node` project because it runs a shell.
 */
import { spawnSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { z } from "zod";

const UITESTS = "ios/UITests";
const PLAN = `${UITESTS}/TestPlans/Screens.xctestplan`;
const WORKFLOW = ".github/workflows/ios.yml";
const SUITE = /\bclass\s+(\w+)\s*:\s*XCTestCase\b/gu;

const targetSchema = z.object({ skippedTests: z.array(z.string()) });
const planSchema = z.object({ testTargets: z.array(targetSchema) });

function part(name: string) {
  const { status, stdout } = spawnSync(
    "/bin/sh",
    ["ios/scripts/screen-part", name],
    { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
  );
  return { status, lines: stdout.split("\n").filter(Boolean) };
}

/**
The suites a part names, each after the flag that part gives xcodebuild.
*/
function named(name: string, flag: string): readonly string[] {
  const { lines } = part(name);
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
    expect(first).toHaveLength(Math.floor(suites.size / 3));
    expect(second).toHaveLength(Math.ceil(suites.size / 3));
    expect(new Set(named("3", "-skip-testing"))).toStrictEqual(new Set(both));
  });

  it("are all run by ios.yml, and there is no fourth", () => {
    expect(readFileSync(WORKFLOW, "utf8")).toContain("part: [1, 2, 3]");
    expect(part("4").status).toBe(3);
  });
});
