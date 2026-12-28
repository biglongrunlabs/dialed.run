/**
 * **A route loader calls no POST server function, unless it says what ties
 * the write to the runner** (SA-L03, design 230).
 *
 * A loader runs on the page's GET, and on a server render its call to a
 * server function is in-process: neither the function's declared method
 * nor the CSRF middleware in `src/start.ts` sees it. A link from anywhere
 * is a GET. So a loader that writes needs a reason the write is the
 * runner's own, and each one is listed here with it.
 *
 * A loader is followed: into a function the route names instead of writing
 * one, into the module that function comes from, and into whatever it is
 * handed (`garmentLoader(requireSession, …, bellStateFn)`). It stops at a
 * server function, whose method is the answer. It does not follow a
 * parameter, or a name taken by `import(…)`.
 *
 * Read as code: a route and a `functions.ts` cannot be imported by a test.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, SourceTree, takenBy } from "./source-tree";

const GUARDED = new Map([
  [
    "src/routes/onboarding/done.tsx completeOnboardingFn",
    "writes only for the runner's own arrival (lib/fetch-site)",
  ],
  [
    "src/routes/runs/strava-callback.tsx completeStravaConnectFn",
    "needs the OAuth state nonce from this host's own cookie",
  ],
]);

const LOADING = new Set(["loader", "beforeLoad"]);

/**
Something declared at the top of a file.
*/
interface Declared {
  readonly file: ts.SourceFile;
  readonly name: string;
  readonly value: ts.Node;
}

function declaredIn(file: ts.SourceFile, name: string): Declared | undefined {
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
      return { file, name, value: statement };
    }
    if (!ts.isVariableStatement(statement)) continue;
    const found = statement.declarationList.declarations.find(
      (declaration) => declaration.name.getText() === name,
    );
    if (found?.initializer !== undefined) {
      return { file, name, value: found.initializer };
    }
  }
  return undefined;
}

/**
What a file exports as `name`, followed through re-exports.
*/
function exportedFrom(
  tree: SourceTree,
  from: string,
  name: string,
): Declared | undefined {
  const file = tree.module(from);
  if (file === undefined) return undefined;
  const own = declaredIn(file, name);
  if (own !== undefined) return own;
  for (const taken of takenBy(file)) {
    if (taken.exported !== name && taken.exported !== "*") continue;
    const wanted = taken.exported === "*" ? name : taken.name;
    const found = exportedFrom(tree, taken.from, wanted);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
What `name` stands for in `file`: its own declaration, or an import's.
*/
function meaningOf(
  tree: SourceTree,
  file: ts.SourceFile,
  name: string,
): Declared | undefined {
  const own = declaredIn(file, name);
  if (own !== undefined) return own;
  const taken = takenBy(file).find(({ local }) => local === name);
  return taken === undefined
    ? undefined
    : exportedFrom(tree, taken.from, taken.name);
}

/**
Whether an identifier only labels something: `x.name`, `{ name: … }`.
*/
function isLabel(node: ts.Identifier): boolean {
  const { parent } = node;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  );
}

/**
The names used as values anywhere in `node`.
*/
function namesUsedIn(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isTypeNode(child)) return;
    if (ts.isIdentifier(child) && !isLabel(child)) names.add(child.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

/**
 * The method of the server function a declaration builds, or undefined when
 * it builds none: `createServerFn({ method })`, whatever is chained on it or
 * put round it. Anything but a method that reads as GET is taken for a
 * write.
 */
function methodOf({ file, value }: Declared): string | undefined {
  const builder = takenBy(file).find(({ name }) => name === "createServerFn");
  if (builder === undefined) return undefined;
  const methods = pickNodes(file, (node) =>
    ts.isCallExpression(node) &&
    node.expression.getText() === builder.local &&
    node.pos >= value.pos &&
    node.end <= value.end
      ? node.arguments.map((options) => options.getText()).join("")
      : undefined,
  );
  if (methods.length === 0) return undefined;
  return methods.every((options) => options.includes('"GET"')) ? "GET" : "POST";
}

/**
Every server function reached from `node`, by name, with its method.
*/
function serverFunctionsFrom(
  tree: SourceTree,
  file: ts.SourceFile,
  node: ts.Node,
): Map<string, string> {
  const reached = new Map<string, string>();
  const seen = new Set<ts.Node>();
  const follow = (from: ts.SourceFile, at: ts.Node): void => {
    for (const name of namesUsedIn(at)) {
      const meaning = meaningOf(tree, from, name);
      if (meaning === undefined || seen.has(meaning.value)) continue;
      seen.add(meaning.value);
      const method = methodOf(meaning);
      if (method === undefined) follow(meaning.file, meaning.value);
      else reached.set(meaning.name, method);
    }
  };
  follow(file, node);
  return reached;
}

/**
What a route runs before its page: each `loader` and `beforeLoad`.
*/
function loadingIn(file: ts.SourceFile): ts.Node[] {
  return pickNodes(file, (node) =>
    ts.isObjectLiteralElementLike(node) &&
    node.name !== undefined &&
    LOADING.has(node.name.getText())
      ? node
      : undefined,
  );
}

/**
Each server function a route's loading reaches, as `<route> <name>`.
*/
function loadedBy(tree: SourceTree): Map<string, string> {
  const loaded = new Map<string, string>();
  const routes = tree.paths.filter((path) => path.startsWith("src/routes/"));
  for (const path of routes) {
    const file = tree.file(path);
    if (file === undefined) continue;
    for (const loading of loadingIn(file)) {
      for (const [name, method] of serverFunctionsFrom(tree, file, loading)) {
        loaded.set(`${path} ${name}`, method);
      }
    }
  }
  return loaded;
}

function postsIn(loaded: ReadonlyMap<string, string>): string[] {
  return Array.from(loaded, ([call, method]) =>
    method === "POST" ? [call] : [],
  ).flat();
}

describe("route loaders", () => {
  const loaded = loadedBy(appTree());

  it("are followed to the server functions they call, wherever those are named", () => {
    expect(Array.from(loaded, ([call]) => call)).toEqual(
      expect.arrayContaining([
        // In the loader itself.
        "src/routes/runs/backlog.tsx bellStateFn",
        // In a function the route names.
        "src/routes/onboarding/name.tsx listDraftsFn",
        // In a loader the module exports.
        "src/routes/terms.tsx legalPageQuery",
        // Handed to one.
        "src/routes/closet/$itemId.tsx viewerUnitsQuery",
      ]),
    );
  });

  it("call no POST server function but the guarded ones", () => {
    expect(postsIn(loaded).filter((call) => !GUARDED.has(call))).toStrictEqual(
      [],
    );
  });

  it("still make every guarded call, so the list says nothing stale", () => {
    expect(new Set(postsIn(loaded))).toStrictEqual(new Set(GUARDED.keys()));
  });
});

/**
A route whose file is `route`, beside a module with one read and one write.
*/
function postsOf(route: string): string[] {
  const tree = new SourceTree({
    "src/routes/probe.tsx": `
      import { goFn, readFn, startPage } from "../modules/probe";
      import { saveFn as keep } from "../modules/probe/functions";
      ${route}
    `,
    "src/modules/probe/index.ts": `
      export * from "./functions";
      export { saveFn as goFn } from "./functions";
    `,
    "src/modules/probe/functions.ts": `
      import { createServerFn } from "@tanstack/react-start";
      export const readFn = createServerFn({ method: "GET" }).handler(read);
      export const saveFn = createServerFn({
        method: "POST",
      }).validator(input).handler(save);
      export async function startPage() { return saveFn({ data: {} }); }
    `,
  });
  return postsIn(loadedBy(tree));
}

describe("the loader check", () => {
  it.each([
    ["in the loader", "loader: async () => { await keep({ data: {} }); }"],
    ["in beforeLoad", "beforeLoad: () => goFn({ data: {} })"],
    ["written as a method", "async loader() { await keep({ data: {} }); }"],
    ["through a loader the module exports", "loader: () => startPage()"],
    ["handed on, not called", "loader: loadWith(keep)"],
  ])("sees a write %s", (_where, option) => {
    expect(
      postsOf(`export const Route = createFileRoute("/probe")({ ${option} });`),
    ).toStrictEqual(["src/routes/probe.tsx saveFn"]);
  });

  it("sees a write in a function the route names", () => {
    expect(
      postsOf(`
        export const Route = createFileRoute("/probe")({ loader: arrive });
        async function arrive() { await keep({ data: {} }); }
      `),
    ).toStrictEqual(["src/routes/probe.tsx saveFn"]);
  });

  it("leaves a read, and a write the page makes", () => {
    expect(
      postsOf(`
        export const Route = createFileRoute("/probe")({
          loader: () => readFn(),
          component: Page,
        });
        function Page() { return <button onClick={() => keep({ data: {} })} />; }
      `),
    ).toStrictEqual([]);
  });
});
