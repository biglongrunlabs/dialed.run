import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, SourceTree } from "./source-tree";

/**
 * **`gatesFor` has two production callers** (designs 346 and 370).
 *
 * `src/modules/auth/request-gates.ts` builds every session gate over a
 * getter for a request's headers and a side's session reader and
 * instance. Outside a TanStack request the app's instance loses every
 * cookie it sets (a refreshed session's, a password change's new
 * session), so the web's side is built by `require-user.ts` alone, inside
 * TanStack; the API's, whose instance sets no cookie, by
 * `auth/api-sessions/gate.ts`, over the bearer alone. And both build them
 * over the published terms: `gatesFor`'s `terms` is for tests, since a
 * caller passing an older version would let a runner behind on the terms
 * through every gate.
 */
const DECLARED_IN = "src/modules/auth/request-gates.ts";
const BUILDER = "gatesFor";

/**
Each place a file writes the builder's name, bar the import itself.
*/
function usesIn(file: ts.SourceFile): ts.Node[] {
  return pickNodes(file, (node) =>
    (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
    node.text === BUILDER
      ? node
      : undefined,
  ).filter((node) => !isPlainImport(node));
}

/**
`import { gatesFor }`. Under another name, or handed on, it is a use.
*/
function isPlainImport(node: ts.Node): boolean {
  return (
    ts.isImportSpecifier(node.parent) && node.parent.propertyName === undefined
  );
}

/**
 * What a use hands the builder, on one line; the whole use as written when
 * it is anything but a direct call.
 */
function givenAt(use: ts.Node): string {
  const { parent } = use;
  const text =
    ts.isCallExpression(parent) && parent.expression === use
      ? parent.arguments.map((given) => given.getText()).join(", ")
      : `not a call: ${parent.getText()}`;
  return text.replaceAll(/\s+/gu, " ");
}

function gatesIn(tree: SourceTree): { path: string; given: string }[] {
  return tree
    .naming(BUILDER)
    .filter((file) => file.fileName !== DECLARED_IN)
    .flatMap((file) =>
      usesIn(file).map((use) => ({ path: file.fileName, given: givenAt(use) })),
    )
    .toSorted((a, b) => a.path.localeCompare(b.path));
}

describe("gatesFor", () => {
  it("is used once a side in src, each over its own headers and session, and the published terms", () => {
    const app = appTree();
    const sides = [
      {
        path: "src/modules/auth/api-sessions/gate.ts",
        given: "() => presented, side()",
      },
      {
        path: "src/modules/auth/require-user.ts",
        given: "getRequestHeaders, { session: requestSession, auth }",
      },
      // Stryker's rewrite of a file hides it from the scan.
    ].filter(({ path }) => app.paths.includes(path));
    expect(gatesIn(app)).toStrictEqual(sides);
  });

  it.each([
    [
      "a call, over several lines",
      "gatesFor(\n  headers(a, b),\n  side,\n);",
      "headers(a, b), side",
    ],
    [
      "a parenthesis in a string",
      'gatesFor(read(")"), side, OLD_TERMS);',
      'read(")"), side, OLD_TERMS',
    ],
    [
      "the builder under another name",
      'import { gatesFor as build } from "../auth/request-gates";',
      "not a call: gatesFor as build",
    ],
    [
      "the builder held",
      "const build = gatesFor;",
      "not a call: build = gatesFor",
    ],
    [
      "the builder off the whole module",
      "gates.gatesFor(headers, side);",
      "not a call: gates.gatesFor",
    ],
    [
      "the builder handed on",
      'export { gatesFor } from "../auth/request-gates";',
      "not a call: gatesFor",
    ],
  ])("sees %s", (_how, source, given) => {
    const path = "src/modules/feed/gates.ts";
    expect(gatesIn(new SourceTree({ [path]: source }))).toStrictEqual([
      { path, given },
    ]);
  });

  it("leaves an import and a comment alone", () => {
    const tree = new SourceTree({
      "src/modules/feed/gates.ts":
        'import { gatesFor } from "../auth/request-gates";\n// gatesFor(a, b)',
    });
    expect(gatesIn(tree)).toStrictEqual([]);
  });
});
