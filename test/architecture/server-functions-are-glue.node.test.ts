import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { isExcluded, isRoute } from "./ratchet-glob";
import {
  appTree,
  lastNameOf,
  SourceTree,
  takenBy,
  unwrapped,
} from "./source-tree";

/**
 * **A file no test can import holds nothing worth testing** (R-41).
 *
 * Every route, and every module file that pulls in TanStack Start, sits
 * outside the mutation gate, so a decision in one is a decision no gate can
 * see. Such a file may import, wire and delegate; it may not branch, loop,
 * throw, or declare a schema — a zod schema is a trust boundary, and trust
 * boundaries belong in `inputs.ts` next door where a test can reach them.
 *
 * The files are the ones `stryker.conf.json` excludes, and
 * `server-functions-are-glue.test.ts` holds that list, in Workers, to
 * exactly the files that cannot be imported.
 *
 * A route that only answers a request (`.ts`, with no page) is not read:
 * its handler may turn a missing session away itself (`ops-are-shared`).
 *
 * The last of what `workIn` names is about JSX, and it is why this rule is
 * stricter for a route than a reader might expect.
 *
 * Nothing can execute the markup a route chooses. `{items.map(…)}` is a
 * list nobody can assert on; `{x ? <A/> : <B/>}` is an empty state nobody
 * can reach. Those are precisely the decisions worth a test, and CLAUDE.md
 * already says where they belong — "loaders/actions call module server
 * functions and render module components — no business logic in route
 * files". Moving one into a component is not a chore this rule invented; it
 * is the architecture the repo already claims, and the component it lands
 * in is testable.
 */
const STATEMENTS: ReadonlyMap<ts.SyntaxKind, string> = new Map([
  [ts.SyntaxKind.IfStatement, "an `if`"],
  [ts.SyntaxKind.SwitchStatement, "a `switch`"],
  [ts.SyntaxKind.ForStatement, "a loop"],
  [ts.SyntaxKind.ForInStatement, "a loop"],
  [ts.SyntaxKind.ForOfStatement, "a loop"],
  [ts.SyntaxKind.WhileStatement, "a loop"],
  [ts.SyntaxKind.DoStatement, "a loop"],
  [ts.SyntaxKind.TryStatement, "a `try`"],
  [ts.SyntaxKind.ThrowStatement, "a `throw`"],
]);

/**
The operators whose right side is only sometimes reached.
*/
const SOMETIMES = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

function isMarkup(expression: ts.Expression): boolean {
  const written = unwrapped(expression);
  return (
    ts.isJsxElement(written) ||
    ts.isJsxSelfClosingElement(written) ||
    ts.isJsxFragment(written)
  );
}

/**
What a node decides that a test should reach, or undefined.
*/
function workAt(node: ts.Node): string | undefined {
  const statement = STATEMENTS.get(node.kind);
  if (statement !== undefined) return statement;
  if (ts.isCallExpression(node) && lastNameOf(node.expression) === "map") {
    return "a `.map(`";
  }
  if (
    ts.isConditionalExpression(node) &&
    (isMarkup(node.whenTrue) || isMarkup(node.whenFalse))
  ) {
    return "a JSX ternary";
  }
  if (
    ts.isBinaryExpression(node) &&
    SOMETIMES.has(node.operatorToken.kind) &&
    isMarkup(node.right)
  ) {
    return "a JSX `&&`";
  }
  // `z.` as a value or a type, wherever the file has it from.
  const isZod =
    (ts.isPropertyAccessExpression(node) && isZ(node.expression)) ||
    (ts.isQualifiedName(node) && isZ(node.left));
  return isZod ? "a zod schema" : undefined;
}

function isZ(node: ts.Node): boolean {
  return ts.isIdentifier(node) && node.text === "z";
}

/**
Each decision in a file that may only wire.
*/
function workIn(file: ts.SourceFile): string[] {
  const isTakingZod = takenBy(file).some(({ from }) =>
    /^zod(?:\/|$)/u.test(from),
  );
  return [
    ...(isTakingZod ? ["a zod schema"] : []),
    ...pickNodes(file, (node) => workAt(node)),
  ];
}

/**
Whether a route has no page: a `.ts` file under `src/routes/`.
*/
function isAnswerOnly(at: string): boolean {
  return at.startsWith("src/routes/") && at.endsWith(".ts");
}

describe("files that cannot be mutation tested are glue", () => {
  const app = appTree();
  const wiring = app.paths.filter(
    (at) =>
      (isRoute(at) && !isAnswerOnly(at)) ||
      (at.startsWith("src/modules/") && isExcluded(at)),
  );

  it("finds the routes and the server functions", () => {
    // A scan that matched nothing would pass everything below.
    expect(wiring).toEqual(
      expect.arrayContaining([
        "src/routeTree.gen.ts",
        "src/routes/__root.tsx",
        "src/modules/auth/require-user.ts",
        "src/modules/closet/functions.ts",
      ]),
    );
  });

  it("import, wire and delegate, nothing else", () => {
    const work = wiring
      .flatMap((at) => app.file(at) ?? [])
      .flatMap((file) =>
        workIn(file).map((what) => `${file.fileName} contains ${what}`),
      );
    expect(work).toStrictEqual([]);
  });
});

function workOf(source: string): string[] {
  const at = "src/routes/probe.tsx";
  const file = new SourceTree({ [at]: source }).file(at);
  return file === undefined ? ["no file"] : workIn(file);
}

describe("the glue check", () => {
  it.each([
    ["an `if`", "if (a) go();"],
    ["a `switch`", 'switch (a) { case "x": go(); }'],
    ["a loop", "for (const a of b) go(a);"],
    ["a loop", "for (const a in b) go(a);"],
    ["a loop", "for (let i = 0; i < 2; i += 1) go(i);"],
    ["a loop", "while (a) go();"],
    ["a loop", "do go(); while (a);"],
    ["a `try`", "try { go(); } catch { stop(); }"],
    ["a `throw`", "const stop = () => { throw notFound(); };"],
    ["a zod schema", "const input = z.string();"],
    ["a zod schema", "type Input = z.infer<typeof input>;"],
    ["a zod schema", 'import { z as zod } from "zod";'],
    ["a zod schema", 'import { object } from "zod/mini";'],
    ["a `.map(`", "const list = items.map(go);"],
    ["a `.map(`", "const list = items?.map(go);"],
    ["a `.map(`", 'const list = items["map"](go);'],
    ["a `.map(`", "const list = items\n  .map<Go>(go);"],
    ["a `.map(`", "const said = `${items.map(go).join()}`;"],
    ["a JSX ternary", "const page = a ? <A /> : <B />;"],
    ["a JSX ternary", "const page = a ? (<A>x</A>) : null;"],
    ["a JSX ternary", "const page = a ? undefined : <B />;"],
    ["a JSX ternary", "const page = a ? <>x</> : null;"],
    ["a JSX `&&`", "const page = <p>{a && <A />}</p>;"],
    ["a JSX `&&`", "const page = <p>{a && (<>x</>)}</p>;"],
    ["a JSX `&&`", "const page = a ?? <A />;"],
  ])("finds %s in %s", (what, source) => {
    expect(workOf(source)).toStrictEqual([what]);
  });

  it.each([
    ["a comment", "// if (a) throw b; items.map(go)"],
    ["a string", 'const said = "if (a) items.map(go)";'],
    ["a sentence on the page", "const page = <p>Try again, if (a) or z.b</p>;"],
    ["a choice of words", 'const said = a ? "one" : "two";'],
    ["a fallback value", "const said = a ?? b;"],
    ["a component", "const page = <Items items={items} />;"],
  ])("leaves %s alone", (_, source) => {
    expect(workOf(source)).toStrictEqual([]);
  });
});
