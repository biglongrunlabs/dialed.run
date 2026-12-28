/**
 * CI's screen tests are split over two runners (design 375), and
 * `ios/scripts/screen-part` says which runs what. The first part runs the
 * suites it names and the second skips the ones it names, so each suite runs
 * once when the two name the same ones. What is checked is that they do, and
 * that what they name is half of the screen suites in the tree.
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

describe("the two halves of CI's screen tests", () => {
  it("run every screen suite once between them", () => {
    const suites = screenSuites();
    const named = part("1").lines.map((line) =>
      line.replace("-only-testing:DialedUITests/", ""),
    );
    expect(named.filter((suite) => !suites.has(suite))).toStrictEqual([]);
    expect(new Set(named).size).toBe(Math.ceil(suites.size / 2));
    expect(part("2").lines).toStrictEqual(
      named.map((suite) => `-skip-testing:DialedUITests/${suite}`),
    );
  });

  it("are both run by ios.yml, and there is no third", () => {
    expect(readFileSync(WORKFLOW, "utf8")).toContain("part: [1, 2]");
    expect(part("3").status).toBe(3);
  });
});
