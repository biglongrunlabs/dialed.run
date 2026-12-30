/**
 * The app's page routes, parsed: each `.tsx` file in `src/routes/` with
 * what it hands the router (#1663, design 506). A test can't import a
 * route, so a rule about one is read from its code.
 *
 * An option is read where it is written: `loader: offerAndDrafts` is the
 * function `offerAndDrafts` names, in this file or another.
 */
import ts from "typescript";

import { patternNames } from "../../scripts/build-on-call/bindings";
import { pickNodes } from "../../scripts/diagrams/syntax";
import { type Component, isFn } from "./drawing";
import { type Element, isElement, tagOf } from "./jsx-tree";
import { nameOfMember, textOf } from "./server-functions";
import {
  declarationOf,
  type Found,
  isNameOf,
  type SourceTree,
  takenBy,
  unwrapped,
} from "./source-tree";

const ROUTER = "@tanstack/react-router";

export interface Route {
  readonly file: ts.SourceFile;
  /**
  Its address; undefined for the root.
  */
  readonly address: string | undefined;
  readonly options: ts.ObjectLiteralExpression;
}

function routeIn(file: ts.SourceFile): Route {
  const taken = takenBy(file);
  const isRouter = (called: ts.Expression, name: string): boolean =>
    isNameOf(called, taken, { from: ROUTER, name });
  const routes = pickNodes(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const { expression } = node;
    const isPage =
      ts.isCallExpression(expression) &&
      isRouter(expression.expression, "createFileRoute");
    if (!isPage && !isRouter(expression, "createRootRoute")) return;
    const [given] = node.arguments;
    const options = given === undefined ? undefined : unwrapped(given);
    return options !== undefined &&
      ts.isObjectLiteralExpression(options) &&
      !options.properties.some((one) => ts.isSpreadAssignment(one))
      ? {
          file,
          address: isPage ? textOf(expression.arguments[0]) : undefined,
          options,
        }
      : undefined;
  });
  const [route] = routes;
  // Said aloud, or a route written another way would pass every rule.
  if (route === undefined || routes.length > 1) {
    throw new Error(`${file.fileName}: can't read this file's one route`);
  }
  return route;
}

export function routesIn(tree: SourceTree): Route[] {
  return tree.paths
    .filter((at) => at.startsWith("src/routes/") && at.endsWith(".tsx"))
    .flatMap((at) => tree.file(at) ?? [])
    .map((file) => routeIn(file));
}

/**
The function or value behind an expression, where it is written.
*/
function behind(tree: SourceTree, { file, node }: Found): Found {
  const value =
    ts.isVariableDeclaration(node) && node.initializer !== undefined
      ? node.initializer
      : node;
  const written = ts.isExpression(value) ? unwrapped(value) : value;
  const found = ts.isIdentifier(written)
    ? declarationOf(tree, file, written.text)
    : undefined;
  return found === undefined || found.node === node
    ? { file, node: written }
    : behind(tree, found);
}

/**
What a route gives the router as `name`; undefined when it gives nothing.
*/
export function optionOf(
  tree: SourceTree,
  { file, options }: Route,
  name: string,
): Found | undefined {
  const member = options.properties.find((one) => nameOfMember(one) === name);
  if (member === undefined) return undefined;
  if (ts.isPropertyAssignment(member)) {
    return behind(tree, { file, node: member.initializer });
  }
  return ts.isShorthandPropertyAssignment(member)
    ? behind(tree, { file, node: member.name })
    : { file, node: member };
}

/**
Each element a node's code writes, wherever in it.
*/
export function elementsIn(node: ts.Node): Element[] {
  const found: Element[] = [];
  const visit = (child: ts.Node): void => {
    if (isElement(child)) found.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
The name `local`'s own module gives it, whatever this file calls it.
*/
export function namedAs(file: ts.SourceFile, local: string): string {
  const one = takenBy(file).find((taken) => taken.local === local);
  return one === undefined || one.name === "*" ? local : one.name;
}

/**
 * What each screen draws: its route's `component`. A layout is not one: it
 * draws an `<Outlet>` round the pages under it (`/desk` seats the top bar's
 * Sign out, R55·194), and each of those is a screen.
 */
export function screensDrawnIn(tree: SourceTree): Component[] {
  const screens: Component[] = [];
  for (const route of routesIn(tree)) {
    const component = optionOf(tree, route, "component");
    if (component === undefined) continue;
    const { file, node } = component;
    if (!isFn(node)) {
      throw new Error(`${route.file.fileName}: can't read its component`);
    }
    const isLayout = elementsIn(node).some(
      (element) => namedAs(file, tagOf(element)) === "Outlet",
    );
    if (isLayout) continue;
    const name = ts.isFunctionDeclaration(node) ? node.name?.text : undefined;
    screens.push({ file, name: name ?? "component", fn: node });
  }
  return screens;
}

/**
What a block, or a file, gives `name` in its own statements.
*/
function givenIn(block: ts.Node, name: string): ts.Expression[] {
  return ts.isBlock(block) || ts.isSourceFile(block)
    ? block.statements
        .filter((statement) => ts.isVariableStatement(statement))
        .flatMap(({ declarationList }) => [...declarationList.declarations])
        .filter((declaration) => patternNames(declaration.name).includes(name))
        .flatMap(({ initializer }) => initializer ?? [])
    : [];
}

/**
What the nearest scope gives a name; undefined for a parameter.
*/
function givenTo(name: ts.Identifier): ts.Expression | undefined {
  const { text } = name;
  for (let at: ts.Node = name; !ts.isSourceFile(at); at = at.parent) {
    const isParameter =
      ts.isFunctionLike(at) &&
      at.parameters.some((one) => patternNames(one.name).includes(text));
    if (isParameter) return undefined;
    const [given] = givenIn(at.parent, text);
    if (given !== undefined) return given;
  }
  return undefined;
}

/**
 * What `written` is read from, followed through the names that hold it: the
 * expression behind `bell` in `const { bell } = loaded`, where `loaded` is
 * `Route.useLoaderData()`. A name is the nearest one in scope, and a
 * parameter is as far as it goes.
 */
export function heldBy(written: ts.Expression): ts.Expression {
  let at = unwrapped(written);
  while (ts.isIdentifier(at)) {
    const given = givenTo(at);
    if (given === undefined) return at;
    at = unwrapped(given);
  }
  return at;
}
