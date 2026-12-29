import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, SourceTree } from "./source-tree";

/**
 * No file in `src/` is imported only for what it does at load (#854).
 *
 * `package.json`'s `sideEffects` tells the bundler that our modules do
 * nothing at load but declare, so it can leave out one whose exports a page
 * doesn't use. That is what keeps a barrel (`ui/index.ts`) from putting every
 * screen's parts in the first load. The cost is that `import "./setup"` runs
 * under vitest and is dropped, silently, from the build. Import a name from
 * the module and call it instead. CSS is the one exception, and
 * `sideEffects` names it.
 *
 * Whether the setting still works is `check:bundle`'s budget to say.
 */
function isTakingNoName(clause: ts.ImportClause | undefined): boolean {
  if (clause === undefined) return true;
  const { name, namedBindings } = clause;
  return (
    name === undefined &&
    namedBindings !== undefined &&
    ts.isNamedImports(namedBindings) &&
    namedBindings.elements.length === 0
  );
}

function droppedFromTheBuild(file: ts.SourceFile): string[] {
  return pickNodes(file, (node) =>
    ts.isImportDeclaration(node) &&
    isTakingNoName(node.importClause) &&
    ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : undefined,
  ).filter((path) => !path.endsWith(".css"));
}

function droppedIn(tree: SourceTree): string[] {
  return tree
    .naming("import")
    .flatMap((file) =>
      droppedFromTheBuild(file).map((path) => `${file.fileName}: ${path}`),
    );
}

describe("a module imported only for its side effects", () => {
  it.each([
    'import { a } from "./a";\nimport "./setup";\nimport "../styles.css";',
    'import { a } from "./a"; import "./setup";',
    'import {} from "./setup";',
    'import\n  "./setup";',
    '/* first */ import "./setup";',
  ])("is found in: %s", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(droppedIn(tree)).toStrictEqual(["src/planted.ts: ./setup"]);
  });

  it("is not found in one that takes a name, or in text", () => {
    const source = [
      'import a, {} from "./a";',
      'import * as b from "./b";',
      "const text = `",
      'import "./setup";',
      "`;",
    ].join("\n");
    expect(droppedIn(new SourceTree({ "src/planted.ts": source }))).toEqual([]);
  });

  it("is nowhere in src", () => {
    const app = appTree();
    expect(app.paths.length).toBeGreaterThan(500);
    expect(droppedIn(app)).toStrictEqual([]);
  });
});
