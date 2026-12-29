/**
 * A test that lints with the repo's typed program stays in a folder
 * `vitest.config.ts` leaves out under Stryker (design 492). One anywhere
 * else would load that program in each of Stryker's four processes at once. A
 * test lints when it reads `lintText` or `lintFiles` off anything, or takes
 * from a file in `test/` that does.
 *
 * In the `node` project because it reads the tests from disk.
 */
import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { lastNameOf, SourceTree, takenBy, treeOf } from "./source-tree";

const LINTS = new Set(["lintText", "lintFiles"]);
const LEFT_OUT = /^test\/(?:eslint|lint)\//u;

/**
What a node reads off something: `eslint.lintText`, `{ lintText }`.
*/
function memberReadAt(node: ts.Node): string | undefined {
  if (ts.isBindingElement(node)) {
    return (node.propertyName ?? node.name).getText();
  }
  return ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
    ? lastNameOf(node)
    : undefined;
}

function doesLint(file: ts.SourceFile): boolean {
  return pickNodes(file, memberReadAt).some((name) => LINTS.has(name));
}

function moduleOf(at: string): string {
  return at.replace(/(?:\/index)?\.tsx?$/u, "");
}

/**
Every file that lints, or takes from one that does, however far.
*/
function lintingIn(tree: SourceTree): string[] {
  const found = [...LINTS]
    .flatMap((name) => tree.naming(name))
    .filter((file) => doesLint(file))
    .map((file) => file.fileName);
  const seen = new Set<string>();
  while (found.length > 0) {
    const at = found.pop() ?? "";
    if (seen.has(at)) continue;
    seen.add(at);
    const from = moduleOf(at);
    const takers = tree
      .naming(from.slice(from.lastIndexOf("/") + 1))
      .filter((file) => takenBy(file).some((taken) => taken.from === from));
    found.push(...takers.map((file) => file.fileName));
  }
  return [...seen].filter((at) => /\.test\.tsx?$/u.test(at));
}

describe("the tests that lint", () => {
  const linting = lintingIn(treeOf("test/**/*.{ts,tsx}"));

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

  it.each([
    'await eslint.lintText("a");',
    'await eslint\n  .lintFiles\n  (["src"]);',
    'await eslint["lintText"]("a");',
    "const { lintText: lint } = eslint;",
  ])("are seen by: %s", (source) => {
    const at = "test/feed/planted.node.test.ts";
    expect(lintingIn(new SourceTree({ [at]: source }))).toStrictEqual([at]);
  });

  it("are seen through a helper that lints for them", () => {
    const tree = new SourceTree({
      "test/lint-one.ts":
        "export const lintOne = (s: string) => eslint.lintText(s);",
      "test/lint-all.ts": 'export { lintOne as lint } from "./lint-one";',
      "test/feed/planted.node.test.ts": 'import { lint } from "../lint-all";',
      "test/feed/other.node.test.ts": 'const note = "lint-all";',
    });
    expect(lintingIn(tree)).toStrictEqual(["test/feed/planted.node.test.ts"]);
  });

  it("are not a test that only says the word", () => {
    const tree = new SourceTree({
      "test/feed/planted.node.test.ts":
        'const LINTS = ["lintText"]; // eslint.lintText("a")',
    });
    expect(lintingIn(tree)).toStrictEqual([]);
  });
});
