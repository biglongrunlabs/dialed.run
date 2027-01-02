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

import { parse, pickNodes } from "../../scripts/diagrams/syntax";
import {
  declarationOf,
  itemsOf,
  membersReadAt,
  SourceTree,
  takenBy,
  textOf,
  treeOf,
  unwrapped,
} from "./source-tree";

const LINTS = new Set(["lintText", "lintFiles"]);
const LEFT_OUT = /^test\/(?:eslint|lint)\//u;

function doesLint(file: ts.SourceFile): boolean {
  return pickNodes(file, membersReadAt)
    .flat()
    .some(({ name }) => LINTS.has(name));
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

/**
One `exclude` of a project: when it holds, and the globs it lists. One with
no globs is a spread this cannot read, so it may exclude anything.
*/
interface Exclusion {
  readonly when: string;
  readonly globs?: readonly string[];
}

const UNDER_STRYKER: Exclusion = {
  when: "process.env.STRYKER_MUTATOR_WORKER !== undefined",
  globs: ["test/eslint/**", "test/lint/**"],
};

/**
What an array lists, written in place or under a name at the file's top.
*/
function globsOf(file: ts.SourceFile, value: ts.Expression): string[] {
  const written = unwrapped(value);
  if (ts.isArrayLiteralExpression(written)) return itemsOf(written);
  const held = declarationOf(new SourceTree({}), file, written.getText())?.node;
  return held !== undefined &&
    ts.isVariableDeclaration(held) &&
    held.initializer !== undefined
    ? globsOf(file, held.initializer)
    : [written.getText()];
}

function exclusionsIn(
  object: ts.ObjectLiteralExpression,
  when: readonly string[],
): Exclusion[] {
  return object.properties.flatMap((property): Exclusion[] => {
    if (ts.isSpreadAssignment(property)) {
      const spread = unwrapped(property.expression);
      return ts.isBinaryExpression(spread) &&
        spread.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
        ts.isObjectLiteralExpression(spread.right)
        ? exclusionsIn(spread.right, [...when, spread.left.getText()])
        : [{ when: property.getText() }];
    }
    if (textOf(property.name) !== "exclude") return [];
    return ts.isPropertyAssignment(property)
      ? [
          {
            when: when.join(" && ") || "always",
            globs: globsOf(object.getSourceFile(), property.initializer),
          },
        ]
      : [{ when: property.getText() }];
  });
}

/**
Everything the `node` project leaves out, in the order written.
*/
function nodeExclusions(config: string): Exclusion[] {
  const projects = pickNodes(parse("vitest.config.ts", config), (node) =>
    ts.isObjectLiteralExpression(node) &&
    node.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        textOf(property.name) === "name" &&
        ts.isStringLiteralLike(property.initializer) &&
        property.initializer.text === "node",
    )
      ? node
      : undefined,
  );
  const [project] = projects;
  if (project === undefined || projects.length > 1) {
    throw new Error(`${String(projects.length)} projects are named node`);
  }
  return exclusionsIn(project, []);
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
    expect(
      nodeExclusions(readFileSync("vitest.config.ts", "utf8")),
    ).toStrictEqual([UNDER_STRYKER]);
  });

  it.each([
    ["for good", "exclude: LINTS", [{ ...UNDER_STRYKER, when: "always" }]],
    [
      "and then taken back",
      "...(process.env.STRYKER_MUTATOR_WORKER !== undefined && { exclude: LINTS }), exclude: []",
      [UNDER_STRYKER, { when: "always", globs: [] }],
    ],
    [
      "on every run but Stryker's",
      "...(process.env.STRYKER_MUTATOR_WORKER === undefined && { exclude: LINTS })",
      [
        {
          ...UNDER_STRYKER,
          when: "process.env.STRYKER_MUTATOR_WORKER === undefined",
        },
      ],
    ],
    [
      "in a comment alone",
      "// ...(process.env.STRYKER_MUTATOR_WORKER !== undefined && { exclude: LINTS })\n",
      [],
    ],
    ["by a spread it cannot read", "...shared", [{ when: "...shared" }]],
  ])("are seen left out %s", (_how, setting, exclusions) => {
    const config = `
      const LINTS = ["test/eslint/**", "test/lint/**"];
      export default [
        { test: { name: "worker", exclude: ["test/other/**"] } },
        { test: { name: "node", ${setting} } },
      ];`;
    expect(nodeExclusions(config)).toStrictEqual(exclusions);
  });

  it("need the project to be there", () => {
    expect(() => nodeExclusions("export default [];")).toThrow(
      "0 projects are named node",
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
