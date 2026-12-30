import ts from "typescript";
import { describe, expect, it } from "vitest";

import { isFn } from "./drawing";
import { tagOf } from "./jsx-tree";
import { elementsIn, namedAs, optionOf, type Route, routesIn } from "./routes";
import { type Call, readCode } from "./server-functions";
import {
  appTree,
  isNameOf,
  lastNameOf,
  SourceTree,
  takenBy,
} from "./source-tree";

/**
 * Every page a runner must be signed in for asks before it reads (#2267).
 *
 * A read that needs a session throws without one, and a loader that let it
 * answered 500 ("our end failed") where the runner should have been sent
 * to Log in and back. Eight routes did, and one more did sometimes: it
 * started a read beside its check, so whichever failed first decided.
 *
 * A route that draws the bell is a signed-in page. The legal pages draw it
 * too, through `LegalPage` and `OpenSourcePage`, and are open to anyone, so
 * they are not in this set. A page with no bell (onboarding's steps) is in
 * it for naming a gate. The Desk has a gate of its own
 * (`operatorOrNotFound`, on `/desk`).
 */

interface Gate {
  /**
  Whether it answers later: one that does is waited for or handed back, or
  the page is read before it has answered.
  */
  readonly isLater: boolean;
  /**
  Whether what it is given before the location is the session, unchanged.
  */
  readonly isGivenIt: (
    given: readonly ts.Expression[],
    file: ts.SourceFile,
  ) => boolean;
}

function isGetSession(written: ts.Expression, file: ts.SourceFile): boolean {
  return isNameOf(written, takenBy(file), {
    from: "src/modules/auth/functions",
    name: "getSession",
  });
}

/**
Whether an expression is `await getSession()`, and nothing round it.
*/
function isSession(written: ts.Expression, file: ts.SourceFile): boolean {
  if (!ts.isAwaitExpression(written)) return false;
  const { expression: asked } = written;
  return (
    ts.isCallExpression(asked) &&
    asked.arguments.length === 0 &&
    isGetSession(asked.expression, file)
  );
}

/**
Whether a gate is given one thing before the location, and `reads` is true of it.
*/
function takingOnly(reads: typeof isSession): Gate["isGivenIt"] {
  return ([one, ...rest], file) =>
    one !== undefined && rest.length === 0 && reads(one, file);
}

const GATES: ReadonlyMap<string, Gate> = new Map([
  // It asks for the session itself.
  [
    "requireSession",
    { isLater: true, isGivenIt: ({ length }) => length === 0 },
  ],
  ["viewerContext", { isLater: true, isGivenIt: takingOnly(isGetSession) }],
  ["requireSignedIn", { isLater: false, isGivenIt: takingOnly(isSession) }],
]);

/**
A page that draws the bell, or one without it that names a gate.
*/
function isSignedIn({ file }: Route): boolean {
  return (
    elementsIn(file).some(
      (element) => namedAs(file, tagOf(element)) === "BelledLayout",
    ) || readCode(file, file).names.some((name) => GATES.has(name))
  );
}

/**
What a value can sit in and still always be worked out.
*/
function isAlwaysRun(node: ts.Node): boolean {
  return (
    ts.isAwaitExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isObjectLiteralExpression(node) ||
    ts.isPropertyAssignment(node) ||
    (ts.isPropertyAccessExpression(node) &&
      node.questionDotToken === undefined) ||
    ts.isVariableDeclaration(node) ||
    ts.isVariableDeclarationList(node)
  );
}

/**
Whether `fn` runs `call` before anything else, whatever happens.
*/
function isRunFirst(fn: ts.Node, call: ts.Node): boolean {
  let at = call.parent;
  while (isAlwaysRun(at)) at = at.parent;
  return (
    at === fn ||
    ((ts.isExpressionStatement(at) ||
      ts.isReturnStatement(at) ||
      ts.isVariableStatement(at)) &&
      ts.isBlock(at.parent) &&
      at.parent.parent === fn &&
      at.parent.statements[0] === at)
  );
}

function isWaitedFor({ node }: Call): boolean {
  const { parent } = node;
  return (
    ts.isAwaitExpression(parent) ||
    ts.isReturnStatement(parent) ||
    ts.isArrowFunction(parent)
  );
}

/**
 * Whether a route's `beforeLoad` asks for the session, and gives the gate
 * that and the page the runner is on, before it does anything else. Nothing under it runs, and no
 * page is drawn, until that has answered.
 */
function doesAskFirst(tree: SourceTree, route: Route): boolean {
  const asked = optionOf(tree, route, "beforeLoad");
  if (asked === undefined || !isFn(asked.node)) return false;
  const [first] = readCode(asked.file, asked.node).calls;
  if (first === undefined || !ts.isCallExpression(first.node)) return false;
  const gate = GATES.get(first.name);
  const where = first.node.arguments.at(-1);
  return (
    gate !== undefined &&
    first.from?.startsWith("src/modules/") === true &&
    where !== undefined &&
    lastNameOf(where) === "location" &&
    gate.isGivenIt(first.node.arguments.slice(0, -1), asked.file) &&
    isRunFirst(asked.node, first.node) &&
    (!gate.isLater || isWaitedFor(first))
  );
}

function unaskedIn(tree: SourceTree): string[] {
  return routesIn(tree)
    .filter((route) => isSignedIn(route) && !doesAskFirst(tree, route))
    .map(({ file }) => file.fileName);
}

const TREE = appTree();

function isUnasked(options: string, rest = ""): boolean {
  return (
    unaskedIn(
      new SourceTree({
        "src/routes/a.tsx": `import { createFileRoute } from "@tanstack/react-router";
          import { getSession, requireSession, requireSession as ask } from "../modules/auth/functions";
          import { requireSignedIn, viewerContext } from "../modules/feed/client";
          import { BelledLayout as Shell } from "../modules/notifications/components/BelledLayout";
          export const Route = createFileRoute("/a")({ component: () => <Shell />, ${options} });
          ${rest}`,
      }),
    ).length > 0
  );
}

describe("every signed-in route asks for the session before it reads", () => {
  it("finds the routes", () => {
    const paths = routesIn(TREE)
      .filter((route) => isSignedIn(route))
      .map(({ file }) => file.fileName);
    expect(paths.length).toBeGreaterThanOrEqual(33);
    expect(paths).toContain("src/routes/runs/index.tsx");
    expect(paths).toContain("src/routes/notifications/index.tsx");
    expect(paths).toContain("src/routes/closet/edit.$itemId.tsx");
    expect(paths).toContain("src/routes/onboarding/taplist.tsx");
    expect(paths).not.toContain("src/routes/terms.tsx");
  });

  it("asks first, on each", () => {
    expect(unaskedIn(TREE)).toEqual([]);
  });

  it.each([
    "beforeLoad: ({ location }) => requireSession(location)",
    "beforeLoad: ({ location }) => ask(location)",
    "beforeLoad: (context) => requireSession(context.location)",
    "beforeLoad: ({ location }) => viewerContext(getSession, location)",
    "beforeLoad: async ({ location }) => { await requireSession(location); await more(); }",
    "beforeLoad: async ({ location }) => { requireSignedIn(await getSession(), location); }",
    "beforeLoad: async ({ location }) => ({ is: requireSignedIn(await getSession(), location).user.is })",
    "beforeLoad: async ({ params, location }) => { const context = await viewerContext(getSession, location); await more(params); return context; }",
  ])("passes %s", (options) => {
    expect(isUnasked(options)).toBe(false);
  });

  it("follows a check with a name", () => {
    const named =
      "function first({ location }) { return requireSession(location); }";
    expect(isUnasked("beforeLoad: first", named)).toBe(false);
    expect(isUnasked("beforeLoad: first", "function first() {}")).toBe(true);
  });

  it.each([
    "loader: async () => bellStateFn()",
    "loader: async ({ location }) => { await requireSession(location); return bellStateFn(); }",
    "loader: async (context) => { await Promise.all([page(context), nearbyFn()]); }",
    "beforeLoad: async ({ location }) => { await nearbyFn(); await requireSession(location); }",
    "beforeLoad: ({ location }) => Promise.all([requireSession(location), nearbyFn()])",
    "beforeLoad: ({ location }) => { requireSession(location); }",
    "beforeLoad: async ({ location }) => { if (location.hash) await requireSession(location); }",
    "beforeLoad: async ({ location }) => { if (location.hash) return; await requireSession(location); }",
    "beforeLoad: ({ location }) => location.hash ? requireSession(location) : undefined",
    "beforeLoad: ({ location }) => { const later = () => requireSession(location); }",
    'beforeLoad: () => requireSession("/")',
    "beforeLoad: () => { /* requireSession(location) */ }",
    "beforeLoad: ({ location }) => requireSession(fake, location)",
    "beforeLoad: ({ location }) => viewerContext(async () => fake, location)",
    "beforeLoad: ({ location }) => viewerContext(() => getSession(), location)",
    "beforeLoad: ({ location }) => viewerContext(nearbyFn, location)",
    "beforeLoad: async ({ location }) => { requireSignedIn(getSession(), location); }",
    "beforeLoad: async ({ location }) => { requireSignedIn(await nearbyFn(), location); }",
    "beforeLoad: async ({ location }) => { requireSignedIn(await getSession(nearby), location); }",
    "beforeLoad: async ({ location }) => { requireSignedIn(await getSession().catch(() => ({})), location); }",
    "beforeLoad: async ({ location }) => { requireSignedIn((await Promise.all([getSession(), nearbyFn()]))[0], location); }",
  ])("refuses %s", (options) => {
    expect(isUnasked(options)).toBe(true);
  });
});
