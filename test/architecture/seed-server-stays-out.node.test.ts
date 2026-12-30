import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, SourceTree, takenBy } from "./source-tree";

/**
 * Test-only code never ships in the Worker (`docs/ios/workplan/05-testing.md`
 * §4). The seed server iOS journeys use (#1917) signs runners up and
 * writes rows, and it lives in `e2e/`, beside the Worker. So nothing under
 * `src/` imports from `e2e/`, that server or anything else there.
 */
function isE2e(path: string): boolean {
  return path.split("/").includes("e2e");
}

/**
The paths a file hands `import.meta.glob`, which imports what they match.
*/
function globbedBy(file: ts.SourceFile): string[] {
  return pickNodes(file, (node) =>
    ts.isCallExpression(node) &&
    node.expression.getText(file) === "import.meta.glob"
      ? node
      : undefined,
  ).flatMap((call) =>
    call.arguments
      .flatMap((given) =>
        ts.isArrayLiteralExpression(given) ? [...given.elements] : [given],
      )
      .flatMap((given) => (ts.isStringLiteralLike(given) ? given.text : [])),
  );
}

function offendersIn(tree: SourceTree): string[] {
  return tree
    .naming("e2e")
    .filter(
      (file) =>
        takenBy(file).some(({ from }) => isE2e(from)) ||
        globbedBy(file).some((path) => isE2e(path)),
    )
    .map((file) => file.fileName);
}

describe("e2e support code", () => {
  it("is imported by nothing the Worker or the client is built from", () => {
    const app = appTree();
    expect(app.paths).toContain("src/server.ts");
    expect(offendersIn(app)).toStrictEqual([]);
  });

  it.each([
    'import { startSeedServer } from "../e2e/support/seed-server";',
    'import "../../e2e/support/seed-server";',
    'const seed = await import("../e2e/support/seed-server");',
    'export * from "e2e/support/seed-scenarios";',
    "const seed = await import(`../e2e/support/seed-server`);",
    'type Seed = typeof import("../e2e/support/seed-server");',
    'const all = import.meta.glob("../e2e/support/*.ts");',
    'const all = import.meta.glob(["./a.ts", "../e2e/support/*.ts"]);',
  ])("is seen in: %s", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(offendersIn(tree)).toStrictEqual(["src/planted.ts"]);
  });

  it.each([
    'import x from "./route2e/thing";',
    '// import "../e2e/support/seed-server";',
    "const note = 'import \"../e2e/support/seed-server\"';",
  ])("is not seen in: %s", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(offendersIn(tree)).toStrictEqual([]);
  });
});
