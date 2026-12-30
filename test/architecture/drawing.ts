/**
 * What a component draws, followed into the components it renders: its own
 * file's, and what an import or a barrel's re-export brings. The two h1
 * checks and `routes-stamp-hydration` each say what they look for.
 *
 * **Per component, and per render.** A file often holds several components
 * that never render together, and a component often draws one of two
 * screens. So where it can draw one thing or another (a ternary, an `if`,
 * two `return`s, an object of screens to pick from) it holds one of them,
 * the most or the least, never the sum.
 */
import ts from "typescript";

import { answersOf, declarationOf, type SourceTree } from "./source-tree";

/**
A component's function.
*/
type Fn = ts.FunctionLikeDeclaration;

/**
A component, by the file that declares it and the name it has there.
*/
export interface Component {
  readonly file: ts.SourceFile;
  readonly name: string;
  readonly fn: Fn;
}

/**
A tag in a component's code, and the component it draws, when `src/` has it.
*/
export interface Tag {
  readonly name: string;
  readonly attributes: ts.JsxAttributes;
  readonly component: Component | undefined;
  /**
  The component whose code writes it: `src/a.tsx Page`.
  */
  readonly at: string;
}

export interface Search {
  /**
  What a tag itself adds. Undefined to follow the component it draws.
  */
  readonly read: (tag: Tag) => string[] | undefined;
  /**
  Which way a component falls, where it can draw one thing or another.
  */
  readonly way: "most" | "least";
}

export function isFn(node: ts.Node | undefined): node is Fn {
  return (
    node !== undefined &&
    (ts.isFunctionDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node))
  );
}

/**
The component `name` is in `file`, declared there or brought by an import.
*/
export function componentNamed(
  tree: SourceTree,
  file: ts.SourceFile,
  name: string,
): Component | undefined {
  const found = declarationOf(tree, file, name);
  if (found === undefined) return undefined;
  const { node } = found;
  const fn = ts.isVariableDeclaration(node) ? node.initializer : node;
  if (!isFn(fn)) return undefined;
  const declared = ts.isVariableDeclaration(node) ? node.name : fn.name;
  return {
    file: found.file,
    name: declared?.getText() ?? "default",
    fn,
  };
}

interface Branching {
  readonly condition: ts.Node | undefined;
  readonly branches: readonly ts.Node[];
  /**
  Whether it can draw none of them.
  */
  readonly isOptional: boolean;
}

/**
 * Where a node draws one thing or another: a ternary, an `if`, what `&&`
 * guards, or a table of screens (`pages[section]`) it picks one from.
 */
function branching(node: ts.Node): Branching | undefined {
  if (ts.isConditionalExpression(node)) {
    const branches = [node.whenTrue, node.whenFalse];
    return { condition: node.condition, branches, isOptional: false };
  }
  if (ts.isIfStatement(node)) {
    const { thenStatement, elseStatement, expression: condition } = node;
    return elseStatement === undefined
      ? { condition, branches: [thenStatement], isOptional: true }
      : {
          condition,
          branches: [thenStatement, elseStatement],
          isOptional: false,
        };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  ) {
    return { condition: node.left, branches: [node.right], isOptional: true };
  }
  return ts.isObjectLiteralExpression(node) && node.properties.length > 0
    ? { condition: undefined, branches: node.properties, isOptional: false }
    : undefined;
}

/**
Whether an answer is a blank page (`return undefined`), not one of the screens.
*/
function isNothing(answer: ts.Expression): boolean {
  return (
    answer.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(answer) && answer.text === "undefined")
  );
}

/**
What every component of a tree draws, each read once.
*/
export class Drawing {
  private readonly tree: SourceTree;
  private readonly search: Search;
  private readonly known = new Map<Fn, string[]>();
  private readonly open = new Set<Fn>();

  constructor(tree: SourceTree, search: Search) {
    this.tree = tree;
    this.search = search;
  }

  private pick(lists: readonly string[][]): string[] {
    const [first = [], ...rest] = lists;
    const isMost = this.search.way === "most";
    let picked = first;
    for (const list of rest) {
      const isBetter = isMost
        ? list.length > picked.length
        : list.length < picked.length;
      if (isBetter) picked = list;
    }
    return picked;
  }

  private byTag(node: ts.JsxOpeningLikeElement, by: Component): string[] {
    const name = node.tagName.getText();
    const component = /^[a-z]/u.test(name)
      ? undefined
      : componentNamed(this.tree, by.file, name);
    const at = `${by.file.fileName} ${by.name}`;
    const { attributes } = node;
    return (
      this.search.read({ name, attributes, component, at }) ??
      (component === undefined ? [] : this.by(component))
    );
  }

  private byCode(node: ts.Node, by: Component): string[] {
    if (isFn(node)) {
      const drawn = this.byFunction({ ...by, fn: node });
      // Handed on, it may never run: `rows.map(…)` of no rows.
      return this.search.way === "least" ? [] : drawn;
    }
    // A function's returns are its alternatives, read with it.
    if (ts.isReturnStatement(node) || ts.isFunctionLike(node)) return [];
    const split = branching(node);
    if (split !== undefined) {
      const { condition, branches, isOptional } = split;
      const ways = branches.map((branch) => this.byCode(branch, by));
      return [
        ...(condition === undefined ? [] : this.byCode(condition, by)),
        ...this.pick(isOptional ? [...ways, []] : ways),
      ];
    }
    const own =
      ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)
        ? this.byTag(node, by)
        : [];
    return [...own, ...this.byParts(node, by)];
  }

  private byParts(node: ts.Node, by: Component): string[] {
    const found: string[] = [];
    ts.forEachChild(node, (child) => {
      found.push(...this.byCode(child, by));
    });
    return found;
  }

  private byFunction(component: Component): string[] {
    const { body } = component.fn;
    if (body === undefined) return [];
    if (!ts.isBlock(body)) return this.byCode(body, component);
    const answers = answersOf(component.fn)
      .filter((answer) => !isNothing(answer))
      .map((answer) => this.byCode(answer, component));
    return [...this.byParts(body, component), ...this.pick(answers)];
  }

  /**
  What a component draws, whether `src/` names it or a route writes it.
  */
  by(component: Component): string[] {
    const { fn } = component;
    const known = this.known.get(fn);
    if (known !== undefined) return known;
    // A component that renders itself, through any path, adds nothing.
    if (this.open.has(fn)) return [];
    this.open.add(fn);
    const drawn = this.byFunction(component);
    this.open.delete(fn);
    this.known.set(fn, drawn);
    return drawn;
  }
}
