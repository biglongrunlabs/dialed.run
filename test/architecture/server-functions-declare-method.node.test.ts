import ts from "typescript";
import { describe, expect, it } from "vitest";

import { buildersIn, readCode, textOf, valueOf } from "./server-functions";
import { appTree, SourceTree } from "./source-tree";

/**
 * Every `createServerFn` names its method (review of PR #140).
 *
 * TanStack's default is `GET` (`start-client-core`'s `createServerFn`),
 * and a gate once read the method as "is this a write", believing the
 * default was `POST`. The gate no longer reads it (`auth/terms-gate.ts`),
 * but a method left to the default is still a decision nobody made: what
 * the browser caches, what a link prefetch may call, what a replayed
 * request does. So every server function says which it is.
 *
 * Its options are its method, written out, and nothing else: another option
 * is another decision, and joins this check when something needs it.
 *
 * Read from the parsed source, because a `functions.ts` cannot be imported
 * by a test (`server-functions-are-glue` says why).
 */
const BUILDER = "createServerFn";

/**
What each server function in a file says its method is, or what is wrong:
its options say more or less than that, or the builder is named and not
called.
*/
function methodsIn(file: ts.SourceFile): string[] {
  const code = file.statements
    .filter((statement) => !ts.isImportDeclaration(statement))
    .map((statement) => readCode(file, statement));
  const named = code
    .flatMap(({ names }) => names)
    .filter((name) => name === BUILDER);
  const built = code
    .flatMap(({ calls }) => buildersIn({ file, calls }))
    .map(({ options }) => methodAlone(options) ?? "with no method of its own");
  return [
    ...built,
    ...named.slice(built.length).map(() => "named and not called"),
  ];
}

function methodAlone(options: readonly ts.Expression[]): string | undefined {
  const [only, ...more] = options;
  const isAlone =
    more.length === 0 &&
    only !== undefined &&
    ts.isObjectLiteralExpression(only) &&
    only.properties.length === 1;
  return isAlone ? textOf(valueOf(only, "method")) : undefined;
}

/**
Each server function that does not say GET or POST, by its file.
*/
function undeclaredIn(tree: SourceTree): string[] {
  return tree.naming(BUILDER).flatMap((file) =>
    methodsIn(file)
      .filter((method) => method !== "GET" && method !== "POST")
      .map((said) => `${file.fileName}: ${BUILDER} ${said}`),
  );
}

describe("server functions declare their method", () => {
  const app = appTree();

  it("finds the server functions it checks", () => {
    // A scan that matched nothing would pass everything below.
    const built = app.naming(BUILDER).flatMap((file) => methodsIn(file));
    expect(built.length).toBeGreaterThan(100);
  });

  it("names GET or POST on every one, rather than leaving TanStack's default", () => {
    expect(undeclaredIn(app)).toStrictEqual([]);
  });

  const AT = "src/modules/feed/functions.ts";
  const IMPORT =
    'import { createServerFn as fn } from "@tanstack/react-start";';
  const NONE = `${AT}: createServerFn with no method of its own`;

  it.each([
    ["no options", "createServerFn().handler(go);", NONE],
    ["no method", "createServerFn({}).handler(go);", NONE],
    [
      "another method",
      'createServerFn({ method: "PUT" });',
      `${AT}: createServerFn PUT`,
    ],
    ["a method held elsewhere", "createServerFn({ method });", NONE],
    ["options held elsewhere", "createServerFn(options).handler(go);", NONE],
    ["a type argument", "createServerFn<Go>().handler(go);", NONE],
    [
      "another option",
      'createServerFn({ method: "GET", strict: false });',
      NONE,
    ],
    ["another name", `${IMPORT}\nfn().handler(go);`, NONE],
    [
      "another name, held in a variable",
      "const make = createServerFn;\nmake().handler(go);",
      `${AT}: createServerFn named and not called`,
    ],
  ])("refuses one with %s", (_, source, said) => {
    expect(undeclaredIn(new SourceTree({ [AT]: source }))).toStrictEqual([
      said,
    ]);
  });

  it.each([
    ["GET", 'createServerFn({ method: "GET" }).handler(go);'],
    ["POST", "createServerFn({\n  method: 'POST',\n}).validator(v);"],
    ["neither, in a comment", "// createServerFn().handler(go);"],
    ["neither, in a string", 'const why = "createServerFn()";'],
    ["neither, imported alone", IMPORT],
  ])("passes one that says %s", (_, source) => {
    expect(undeclaredIn(new SourceTree({ [AT]: source }))).toStrictEqual([]);
  });
});
