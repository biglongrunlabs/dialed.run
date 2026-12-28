/**
 * A test that lints with the repo's typed program stays in a folder
 * `vitest.config.ts` leaves out under Stryker (design 492). One anywhere
 * else would load that program in each of Stryker's four processes at once.
 *
 * In the `node` project because it reads the tests from disk.
 */
import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const LINTS = /\.lint(?:Text|Files)\(/u;
const LEFT_OUT = /^test\/(?:eslint|lint)\//u;

const linting = globSync("test/**/*.test.{ts,tsx}").filter((file) =>
  LINTS.test(readFileSync(file, "utf8")),
);

describe("the tests that lint", () => {
  it("are found", () => {
    expect(linting).toContain("test/eslint/measures-door.node.test.ts");
  });

  it("are all in the folders left out under Stryker", () => {
    expect(linting.filter((file) => !LEFT_OUT.test(file))).toStrictEqual([]);
  });

  it("are left out by the node project, and only under Stryker", () => {
    const config = readFileSync("vitest.config.ts", "utf8");
    expect(config).toContain(
      'const LINT_RULE_TESTS = ["test/eslint/**", "test/lint/**"];',
    );
    const node = config.slice(config.indexOf('name: "node"'));
    expect(node.slice(0, node.indexOf('name: "browser"'))).toContain(
      "...(process.env.STRYKER_MUTATOR_WORKER !== undefined && {\n              exclude: LINT_RULE_TESTS,\n            }),",
    );
  });
});
