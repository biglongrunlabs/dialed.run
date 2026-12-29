import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, lastNameOf, SourceTree } from "./source-tree";

/**
 * **`STATIC` holds only what CI builds from public, openly licensed
 * sources** (owner, 2026-12-07; design 343, #966): the share cards' faces
 * and emoji. Nothing a user uploaded, nothing personal, nothing secret.
 *
 * The Worker therefore only reads it, in one place: the card renderer
 * hands it to the asset loader, whose store type has a `get` and nothing
 * else (`og/card-assets.ts`). CI's card-assets jobs are the only writer,
 * with a token scoped to `dialed-static` alone. A second reader, or any
 * write, puts something into a bucket whose rule is that nothing of the
 * app's own goes in, so it fails here first (law 10). The binding itself
 * is pinned in `test/bindings-conformance.test.ts`.
 */
const BINDING = "STATIC";
const RENDERER = "src/modules/ops/public-web/og/render.ts";

/**
The name or the string `STATIC`, however the binding is reached.
*/
function namesOf(file: ts.SourceFile): ts.Node[] {
  return pickNodes(file, (node) =>
    (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
    node.text === BINDING
      ? node
      : undefined,
  );
}

/**
Whether a use is `store: env.STATIC`, the loader's read-only store.
*/
function isStore(name: ts.Node): boolean {
  const read = name.parent;
  return (
    ts.isPropertyAccessExpression(read) &&
    lastNameOf(read.expression) === "env" &&
    ts.isPropertyAssignment(read.parent) &&
    read.parent.name.getText() === "store"
  );
}

function usesIn(tree: SourceTree): { path: string; isStore: boolean }[] {
  return tree.naming(BINDING).flatMap((file) =>
    namesOf(file).map((name) => ({
      path: file.fileName,
      isStore: isStore(name),
    })),
  );
}

describe("the STATIC bucket", () => {
  it("is named in code by the card renderer alone, once, as the loader's read-only store", () => {
    const app = appTree();
    // Stryker's rewrite of the renderer hides it from the scan.
    expect(usesIn(app)).toStrictEqual(
      app.paths.includes(RENDERER) ? [{ path: RENDERER, isStore: true }] : [],
    );
  });

  it.each([
    'await env.STATIC.put("fonts/a.ttf", bytes);',
    'await env["STATIC"].get("fonts/a.ttf");',
    "const { STATIC: bucket } = env;",
    "const text = `${await env.STATIC.head(key)}`;",
    "const all = { bucket: env.STATIC };",
  ])("sees another use: %s", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(usesIn(tree)).toStrictEqual([
      { path: "src/planted.ts", isStore: false },
    ]);
  });

  it.each([
    "// env.STATIC is CI's to write",
    'const note = "STATIC holds the fonts";',
  ])("leaves alone: %s", (source) => {
    expect(usesIn(new SourceTree({ "src/planted.ts": source }))).toEqual([]);
  });
});
