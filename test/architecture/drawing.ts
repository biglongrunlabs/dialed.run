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
import {
  answersOf,
  declarationOf,
  type Found,
  lastNameOf,
  type SourceTree,
  unwrapped,
} from "./source-tree";
import { typesHanded, typesOf } from "./type-members";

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
The name a declaration gives, or undefined for a default export with none.
*/
function declaredNameOf(node: ts.Node): string | undefined {
  return ts.isVariableDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node)
    ? node.name?.getText()
    : undefined;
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
  return isFn(fn)
    ? { file: found.file, name: declaredNameOf(node) ?? "default", fn }
    : undefined;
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

const EITHER: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
]);

const ROUTES: ReadonlySet<string | undefined> = new Set([
  "createFileRoute",
  "createRootRoute",
]);

/**
 * Whether a call builds the file's `Route`, which holds a route's screens
 * and draws none of them where `Route.useParams()` reads.
 */
function isRoute(given: ts.Node): boolean {
  if (!ts.isCallExpression(given)) return false;
  const { expression } = given;
  return (
    ROUTES.has(lastNameOf(expression)) ||
    (ts.isCallExpression(expression) &&
      ROUTES.has(lastNameOf(expression.expression)))
  );
}

/**
What gives every value of an object at once.
*/
const EACH_VALUE = /^Object\.(?:values|entries|assign)$/u;

/**
Whether a type says a component, whoever hands it.
*/
function isComponentType(type: ts.Node): boolean {
  return (
    ts.isFunctionTypeNode(type) ||
    ts.isTypeQueryNode(type) ||
    (ts.isTypeReferenceNode(type) &&
      ["ComponentType", "FC", "FunctionComponent"].includes(
        type.typeName.getText().replace(/^React\./u, ""),
      ))
  );
}

/**
The tags a type allows (`"h2" | "h3"`); undefined when it says otherwise.
*/
function tagsOf(type: ts.Node): string[] | undefined {
  if (ts.isUnionTypeNode(type)) {
    const each = type.types.map((one) => tagsOf(one));
    return each.every((tags) => tags !== undefined) ? each.flat() : undefined;
  }
  return ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)
    ? [type.literal.text]
    : undefined;
}

/**
 * One thing a tag can be: a component, or a tag by name. A package's
 * component, a context and one a prop hands in are names: a component that
 * is handed on counts where it is handed.
 */
type TagWay = Component | string;

/**
Every thing the tag `written` can be; undefined when the code doesn't say.
*/
function tagWays(
  tree: SourceTree,
  file: ts.SourceFile,
  written: ts.Node,
  name: string,
): TagWay[] | undefined {
  const node = ts.isExpression(written) ? unwrapped(written) : written;
  const eachOf = (parts: readonly ts.Node[]): TagWay[] | undefined => {
    const ways = parts.map((part) => tagWays(tree, file, part, name));
    return ways.every((way) => way !== undefined) ? ways.flat() : undefined;
  };
  if (isFn(node)) return [{ file, name, fn: node }];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isIdentifier(node)) return waysNamed(tree, file, node);
  if (ts.isClassDeclaration(node)) {
    return eachOf(
      node.members.filter(
        (member) =>
          ts.isMethodDeclaration(member) && member.name.getText() === "render",
      ),
    );
  }
  if (ts.isConditionalExpression(node)) {
    return eachOf([node.whenTrue, node.whenFalse]);
  }
  if (ts.isBinaryExpression(node) && EITHER.has(node.operatorToken.kind)) {
    return eachOf([node.left, node.right]);
  }
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === "Provider" ? [name] : undefined;
  }
  if (!ts.isCallExpression(node)) return undefined;
  const called = lastNameOf(node.expression) ?? "";
  if (called === "createContext") return [name];
  return ["memo", "forwardRef"].includes(called)
    ? eachOf(node.arguments.slice(0, 1))
    : undefined;
}

/**
Every thing a name can be as a tag: what a prop's type says, or its value.
*/
function waysNamed(
  tree: SourceTree,
  file: ts.SourceFile,
  name: ts.Identifier,
): TagWay[] | undefined {
  const own = givenTo(name);
  const isItsOwn =
    own !== undefined &&
    (!ts.isVariableDeclaration(own.parent) || ts.isIdentifier(own.parent.name));
  if (isItsOwn) return tagWays(tree, file, own, name.text);
  if (own !== undefined || typesHanded(name) !== undefined) {
    const each = typesOf(name).map((type) =>
      isComponentType(type) ? [name.text] : tagsOf(type),
    );
    return each.length > 0 && each.every((ways) => ways !== undefined)
      ? each.flat()
      : undefined;
  }
  const found = declarationOf(tree, file, name.text);
  if (found === undefined) return [name.text];
  const { node } = found;
  const value = ts.isVariableDeclaration(node) ? node.initializer : node;
  const called = declaredNameOf(node) ?? name.text;
  return value === undefined
    ? undefined
    : tagWays(tree, found.file, value, called);
}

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
The error for code this can't follow, by its line.
*/
function lost(node: ts.Node, { file }: Component, what: string): Error {
  const { line } = file.getLineAndCharacterOfPosition(node.getStart());
  return new Error(
    `${file.fileName}:${String(line + 1)}: can't follow ${what}`,
  );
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
    const { attributes, tagName } = node;
    const name = tagName.getText();
    const ways =
      /^[a-z]/u.test(name) || !ts.isExpression(tagName)
        ? [name]
        : tagWays(this.tree, by.file, tagName, name);
    if (ways === undefined) throw lost(node, by, `what <${name}> is`);
    const at = `${by.file.fileName} ${by.name}`;
    return this.pick(
      ways.map((way) =>
        typeof way === "string"
          ? (this.search.read({
              name: way,
              attributes,
              component: undefined,
              at,
            }) ?? [])
          : (this.search.read({ name, attributes, component: way, at }) ??
            this.by(way)),
      ),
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
    throw lost(node, by, "what this holds to where it is drawn");
  }

  /**
   * What a name draws where it is read: what its variable or function
   * holds, here or in the file it is imported from.
   */
  private byName(name: ts.Identifier, by: Component): string[] {
    const found = isRead(name) ? this.heldAt(name, by) : undefined;
    if (found === undefined || isRoute(found.node)) return [];
    const { file, node } = found;
    if (isFn(node)) {
      // Handed on, it may never run.
      return this.search.way === "least"
        ? []
        : this.by({ file, name: name.text, fn: node });
    }
    return this.once(node, () => this.byCode(node, { ...by, file }));
  }

  private heldAt(name: ts.Identifier, { file }: Component): Found | undefined {
    const own = givenTo(name);
    if (own !== undefined) return { file, node: own };
    if (typesHanded(name) !== undefined) return undefined;
    const found = declarationOf(this.tree, file, name.text);
    if (found === undefined) return undefined;
    const { node } = found;
    const value = ts.isVariableDeclaration(node) ? node.initializer : node;
    return value === undefined ? undefined : { ...found, node: value };
  }

  /**
  What a call draws: its function's, when a name says which, and its parts'.
  */
  private byCall(node: ts.CallExpression, by: Component): string[] {
    const callee = unwrapped(node.expression);
    const given = node.arguments.flatMap((part) => this.byCode(part, by));
    if (EACH_VALUE.test(callee.getText()) && given.length > 0) {
      throw lost(node, by, "which of an object's values this draws");
    }
    const called = ts.isIdentifier(callee)
      ? this.heldAt(callee, by)
      : undefined;
    const drawn =
      called !== undefined && isFn(called.node)
        ? this.by({
            file: called.file,
            name: callee.getText(),
            fn: called.node,
          })
        : this.byCode(callee, by);
    return [...drawn, ...given];
  }

  private byCode(node: ts.Node, by: Component): string[] {
    if (ts.isIdentifier(node)) return this.byName(node, by);
    // Counted where it is called.
    if (ts.isFunctionDeclaration(node)) return [];
    if (ts.isVariableDeclaration(node) || ts.isExpressionStatement(node)) {
      return this.bySide(node, by);
    }
    if (ts.isCallExpression(node)) return this.byCall(node, by);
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
