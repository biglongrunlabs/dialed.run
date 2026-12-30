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
 *
 * What a variable holds is counted at each place that reads it, not where
 * it is written. Markup held another way (a `let`, a pattern, a list it is
 * pushed to) throws: this can't say where it is drawn.
 */
import ts from "typescript";

import { patternNames } from "../../scripts/build-on-call/bindings";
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

/**
What a block, or a file, gives `name` in its own statements.
*/
function givenIn(block: ts.Node, name: string): ts.Node[] {
  if (!ts.isBlock(block) && !ts.isSourceFile(block)) return [];
  return block.statements.flatMap((statement): readonly ts.Node[] => {
    if (ts.isFunctionDeclaration(statement)) {
      return statement.name?.text === name ? [statement] : [];
    }
    return ts.isVariableStatement(statement)
      ? statement.declarationList.declarations
          .filter((one) => patternNames(one.name).includes(name))
          .flatMap(({ initializer }) => initializer ?? [])
      : [];
  });
}

/**
What the nearest scope gives a name; undefined for a parameter.
*/
export function givenTo(name: ts.Identifier): ts.Node | undefined {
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
Whether a name is read here: not a member's, a tag's or a prop's own name.
*/
function isRead(name: ts.Identifier): boolean {
  const { parent } = name;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  const isLabel =
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isJsxAttribute(parent)) &&
    parent.name === name;
  const isTag =
    (ts.isJsxOpeningLikeElement(parent) || ts.isJsxClosingElement(parent)) &&
    parent.tagName === name;
  return !isLabel && !isTag;
}

/**
 * Whether what a variable is given can be counted where the variable is
 * read: it is one name, given once, in a scope `givenTo` looks in.
 */
function isFollowed({ name, parent }: ts.VariableDeclaration): boolean {
  return (
    ts.isIdentifier(name) &&
    (parent.flags & ts.NodeFlags.Const) !== 0 &&
    ts.isVariableStatement(parent.parent) &&
    (ts.isBlock(parent.parent.parent) || ts.isSourceFile(parent.parent.parent))
  );
}

/**
 * Whether a file's own constant is what a call built: `Route`, which holds
 * a route's screens and draws none of them where `Route.useParams()` reads.
 */
function isBuiltByTheModule(given: ts.Node): boolean {
  return (
    ts.isCallExpression(given) &&
    ts.isVariableDeclaration(given.parent) &&
    ts.isSourceFile(given.parent.parent.parent.parent)
  );
}

const EITHER: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
]);

interface Branching {
  readonly branches: readonly ts.Node[];
  /**
  Whether it can draw none of them.
  */
  readonly isOptional: boolean;
}

/**
 * Where a node draws one thing or another: a ternary, an `if`, what `&&`
 * guards, either side of `??` or `||`, or a table of screens
 * (`pages[section]`) it picks one from. A condition is asked, not drawn.
 */
function branching(node: ts.Node): Branching | undefined {
  if (ts.isConditionalExpression(node)) {
    return { branches: [node.whenTrue, node.whenFalse], isOptional: false };
  }
  if (ts.isIfStatement(node)) {
    const { thenStatement, elseStatement } = node;
    return elseStatement === undefined
      ? { branches: [thenStatement], isOptional: true }
      : { branches: [thenStatement, elseStatement], isOptional: false };
  }
  if (ts.isBinaryExpression(node)) {
    const { left, right, operatorToken } = node;
    if (operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return { branches: [right], isOptional: true };
    }
    return EITHER.has(operatorToken.kind)
      ? { branches: [left, right], isOptional: false }
      : undefined;
  }
  return ts.isObjectLiteralExpression(node) && node.properties.length > 0
    ? { branches: node.properties, isOptional: false }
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
The component a tag names, when the code round it declares it.
*/
function ownComponent(
  tag: ts.JsxTagNameExpression,
  { file }: Component,
): Component | undefined {
  const fn = ts.isIdentifier(tag) ? givenTo(tag) : undefined;
  return isFn(fn) ? { file, name: tag.getText(), fn } : undefined;
}

/**
What every component of a tree draws, each read once.
*/
export class Drawing {
  private readonly tree: SourceTree;
  private readonly search: Search;
  private readonly known = new Map<ts.Node, string[]>();
  private readonly open = new Set<ts.Node>();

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
      : (ownComponent(node.tagName, by) ??
        componentNamed(this.tree, by.file, name));
    const at = `${by.file.fileName} ${by.name}`;
    const { attributes } = node;
    return (
      this.search.read({ name, attributes, component, at }) ??
      (component === undefined ? [] : this.by(component))
    );
  }

  /**
   * What a statement of its own holds, a variable's or a call's
   * (`rows.push(…)`): it draws nothing there. A variable is counted at
   * each place that reads it, and anything else is said aloud, or a
   * heading would be missed or counted for a state that never draws it.
   */
  private bySide(node: ts.Node, by: Component): string[] {
    const held =
      ts.isVariableDeclaration(node) && isFollowed(node)
        ? []
        : this.byParts(node, by);
    if (held.length === 0) return [];
    const { line } = by.file.getLineAndCharacterOfPosition(node.getStart());
    throw new Error(
      `${by.file.fileName}:${String(line + 1)}: can't follow what this holds to where it is drawn`,
    );
  }

  /**
  What a name draws where it is read: what its variable or function holds.
  */
  private byName(name: ts.Identifier, by: Component): string[] {
    const given = isRead(name) ? givenTo(name) : undefined;
    if (given === undefined || isBuiltByTheModule(given)) return [];
    if (isFn(given)) {
      return this.search.way === "least" ? [] : this.by({ ...by, fn: given });
    }
    return this.once(given, () => this.byCode(given, by));
  }

  private byCode(node: ts.Node, by: Component): string[] {
    if (ts.isIdentifier(node)) return this.byName(node, by);
    // Counted where it is called.
    if (ts.isFunctionDeclaration(node)) return [];
    if (ts.isVariableDeclaration(node) || ts.isExpressionStatement(node)) {
      return this.bySide(node, by);
    }
    if (isFn(node)) {
      const drawn = this.byFunction({ ...by, fn: node });
      // Handed on, it may never run: `rows.map(…)` of no rows.
      return this.search.way === "least" ? [] : drawn;
    }
    // A function's returns are its alternatives, read with it.
    if (ts.isReturnStatement(node) || ts.isFunctionLike(node)) return [];
    const split = branching(node);
    if (split !== undefined) {
      const ways = split.branches.map((branch) => this.byCode(branch, by));
      return this.pick(split.isOptional ? [...ways, []] : ways);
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

  private once(node: ts.Node, read: () => string[]): string[] {
    const known = this.known.get(node);
    if (known !== undefined) return known;
    // A component that renders itself, through any path, adds nothing.
    if (this.open.has(node)) return [];
    this.open.add(node);
    const drawn = read();
    this.open.delete(node);
    this.known.set(node, drawn);
    return drawn;
  }

  /**
  What a component draws, whether `src/` names it or a route writes it.
  */
  by(component: Component): string[] {
    return this.once(component.fn, () => this.byFunction(component));
  }
}
