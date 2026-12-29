/**
 * **Logging in and logging out load the page afresh, and the session is
 * checked before a page is drawn** (#2452).
 *
 * Every place that logs a runner in or out goes on through `openAfresh`
 * (`src/lib/browser/open-afresh.ts`), which makes the next page a full page
 * load; `goOnSignedIn` is log-in's way to it. Sign-up is not here: it sends
 * an email and signs nobody in.
 *
 * A route asks for the session in `beforeLoad`, never in its `loader`: the
 * router draws the page it kept from an earlier visit while the loader runs.
 *
 * Read as code: a route cannot be imported by a test.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, SourceTree, takenBy } from "./source-tree";

/**
The calls that change who is signed in, and the modules a page takes them from.
*/
const CHANGES = new Set([
  "src/modules/auth/client signIn",
  "src/modules/auth/client signOut",
  "src/modules/auth/client signOutEverywhere",
  "src/modules/auth/credentials signIn",
  "src/modules/auth/credentials signOut",
  "src/modules/auth/credentials signOutEverywhere",
  "src/modules/account/functions requestDeletionFn",
]);

const AFRESH = /\b(?:openAfresh|goOnSignedIn)\(/u;

/**
 * A function that is handed a log-out and calls it, with what it names it:
 * its own body is held to the rule, in place of its caller.
 */
const HANDED = {
  to: "useTermsPromptWiring",
  at: "src/modules/account/use-go-home.ts",
  as: "signOut",
};

function isStep(node: ts.Node): boolean {
  return (
    ts.isFunctionLike(node) ||
    ts.isObjectLiteralExpression(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxOpeningElement(node)
  );
}

/**
What a use belongs to: the nearest function, options object or element.
*/
function stepOf(node: ts.Node): ts.Node {
  let at = node.parent;
  while (!isStep(at) && !ts.isSourceFile(at)) at = at.parent;
  return at;
}

function isValueUse(node: ts.Node, name: string): node is ts.Identifier {
  if (!ts.isIdentifier(node) || node.text !== name) return false;
  const { parent } = node;
  return !(
    ts.isImportSpecifier(parent) ||
    ts.isParameter(parent) ||
    (ts.isJsxAttribute(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  );
}

function isHandedOn({ parent }: ts.Node): boolean {
  return (
    ts.isCallExpression(parent) && parent.expression.getText() === HANDED.to
  );
}

interface Use {
  readonly at: string;
  readonly isAfresh: boolean;
}

function usesOf(file: ts.SourceFile, name: string): Use[] {
  return pickNodes(file, (node) =>
    isValueUse(node, name) && !isHandedOn(node)
      ? {
          at: `${file.fileName} ${name}`,
          isAfresh: AFRESH.test(stepOf(node).getText()),
        }
      : undefined,
  );
}

function accountChanges(tree: SourceTree): Use[] {
  const files = ["signIn", "signOut", "requestDeletionFn"].flatMap((word) =>
    tree.naming(word),
  );
  const taken = [...new Set(files)].flatMap((file) =>
    takenBy(file).flatMap(({ from, name, local }) =>
      local !== undefined && CHANGES.has(`${from} ${name}`)
        ? usesOf(file, local)
        : [],
    ),
  );
  const handed = tree.file(HANDED.at);
  return handed === undefined
    ? taken
    : [...taken, ...usesOf(handed, HANDED.as)];
}

/**
What a route may not ask in its loader.
*/
const SESSION_CHECKS =
  /\b(?:requireSession|requireSignedIn|viewerContext|getSession)\b/u;

/**
 * Home is open to anyone and has two faces, so it reads the session to pick
 * one. Its loader blocks (`staleReloadMode`), so no kept face is drawn.
 */
const TWO_FACES = "src/routes/index.tsx";

function loadersThatCheck(tree: SourceTree): string[] {
  const routes = tree.paths.filter((at) => at.startsWith("src/routes/"));
  return routes.filter((at) => {
    const file = tree.file(at);
    const loaders =
      file === undefined
        ? []
        : pickNodes(file, (node) =>
            ts.isObjectLiteralElementLike(node) &&
            node.name?.getText() === "loader"
              ? node.getText()
              : undefined,
          );
    return loaders.some((loader) => SESSION_CHECKS.test(loader));
  });
}

describe("who is signed in", () => {
  const changes = accountChanges(appTree());

  it("changes in the places this test finds", () => {
    expect(new Set(changes.map(({ at }) => at))).toStrictEqual(
      new Set([
        "src/routes/auth/login.tsx signIn",
        "src/routes/desk/route.tsx signOut",
        "src/routes/onboarding/settings/index.tsx signOut",
        "src/routes/account/$section.tsx signOutEverywhere",
        "src/routes/account/$section.tsx requestDeletionFn",
        "src/routes/account/leaving.tsx signOut",
        "src/modules/account/use-go-home.ts signOut",
      ]),
    );
  });

  it("is followed by a full page load in each", () => {
    expect(
      changes.filter(({ isAfresh }) => !isAfresh).map(({ at }) => at),
    ).toStrictEqual([]);
  });
});

describe("a route's session check", () => {
  it("is in beforeLoad, never in its loader", () => {
    expect(loadersThatCheck(appTree())).toStrictEqual([TWO_FACES]);
  });

  it("keeps home's loader blocking", () => {
    expect(appTree().file(TWO_FACES)?.text).toContain(
      'staleReloadMode: "blocking"',
    );
  });
});

function probe(route: string): SourceTree {
  return new SourceTree({
    "src/routes/probe.tsx": `
      import { signIn, signOut as leave } from "../modules/auth/client";
      ${route}
    `,
  });
}

describe("the check itself", () => {
  it.each([
    [
      "a navigation",
      "async () => { await leave(); await navigate({ to: '/' }); }",
    ],
    ["a call handed on", "() => <SignOutButton signOut={leave} />"],
    [
      "a form with another way on",
      "() => useForm({ action: signIn, onSuccess: go })",
    ],
  ])("refuses %s", (_what, code) => {
    expect(accountChanges(probe(`const page = ${code};`))).toStrictEqual([
      { at: expect.stringContaining("probe.tsx") as string, isAfresh: false },
    ]);
  });

  it.each([
    [
      "a loader that asks",
      "loader: async ({ location }) => { await requireSession(location); }",
    ],
    [
      "a loader handed the check",
      "loader: garmentLoader(requireSession, readFn)",
    ],
    ["a loader written as a method", "async loader() { return getSession(); }"],
  ])("refuses %s", (_what, option) => {
    expect(
      loadersThatCheck(probe(`createFileRoute("/probe")({ ${option} });`)),
    ).toStrictEqual(["src/routes/probe.tsx"]);
  });

  it("leaves a check in beforeLoad", () => {
    expect(
      loadersThatCheck(
        probe(
          `createFileRoute("/probe")({ beforeLoad: ({ location }) => requireSession(location), loader: () => readFn() });`,
        ),
      ),
    ).toStrictEqual([]);
  });
});
