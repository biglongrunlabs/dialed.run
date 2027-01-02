/**
 * `src/` as parsed code, for an architecture test whose rule is about the
 * code's shape: who imports a name, what a call is given, what a function
 * reaches (#1663, design 506). `source-text.ts` is for a rule about text.
 *
 * Each file is parsed once, and only when a test asks for it. A test asks
 * for the files that hold a word (`naming`), so it parses a few dozen
 * rather than the thousand there are.
 *
 * It reads syntax and knows no types: a name is followed through imports
 * and re-exports, and never through a parameter or an object's property.
 *
 * For the `node` project: the workers pool cannot load the compiler.
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

import { patternNames } from "../../scripts/build-on-call/bindings";
import { hasModifier, parse, pickNodes } from "../../scripts/diagrams/syntax";
import { isInstrumented } from "./source-text";

/**
 * A module's path from the repository's root, with no extension and no
 * `/index` (`src/db/schema-core`), or a package's name as written.
 */
function moduleNamed(from: string, specifier: string): string {
  const rooted = specifier.startsWith("@/")
    ? specifier.replace("@/", "src/")
    : specifier;
  const isRelative = rooted.startsWith(".");
  if (!isRelative && rooted === specifier) return specifier;
  return path.posix
    .normalize(
      isRelative ? path.posix.join(path.posix.dirname(from), rooted) : rooted,
    )
    .replace(/\.[jt]sx?$/u, "")
    .replace(/\/index$/u, "");
}

/**
One name a file takes from a module.
*/
export interface Taken {
  readonly from: string;
  /**
  The name the module exports it by; `*` for the whole module.
  */
  readonly name: string;
  /**
  What the file calls it; undefined when it only hands it on, or takes
  the module with no name.
  */
  readonly local: string | undefined;
  /**
  The name the file exports it by, when it hands it on.
  */
  readonly exported: string | undefined;
}

type Names = Omit<Taken, "from">;

const WHOLE: Names = { name: "*", local: undefined, exported: undefined };

function importedNames(clause: ts.ImportClause | undefined): Names[] {
  if (clause === undefined) return [WHOLE];
  const { name, namedBindings } = clause;
  const names: Names[] =
    name === undefined
      ? []
      : [{ name: "default", local: name.text, exported: undefined }];
  if (namedBindings === undefined) return names;
  if (ts.isNamespaceImport(namedBindings)) {
    return [...names, { ...WHOLE, local: namedBindings.name.text }];
  }
  return [
    ...names,
    ...namedBindings.elements.map((element) => ({
      name: (element.propertyName ?? element.name).text,
      local: element.name.text,
      exported: undefined,
    })),
  ];
}

function reExportedNames(clause: ts.NamedExportBindings | undefined): Names[] {
  if (clause === undefined) return [{ ...WHOLE, exported: "*" }];
  if (ts.isNamespaceExport(clause)) {
    return [{ ...WHOLE, exported: clause.name.text }];
  }
  return clause.elements.map((element) => ({
    name: (element.propertyName ?? element.name).text,
    local: undefined,
    exported: element.name.text,
  }));
}

function isImportCall(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
  );
}

/**
The module a node names, and what it takes from it.
*/
function namesAt(
  node: ts.Node,
): { module: ts.Node | undefined; names: Names[] } | undefined {
  if (ts.isImportDeclaration(node)) {
    return {
      module: node.moduleSpecifier,
      names: importedNames(node.importClause),
    };
  }
  if (ts.isExportDeclaration(node)) {
    return {
      module: node.moduleSpecifier,
      names: reExportedNames(node.exportClause),
    };
  }
  if (isImportCall(node)) return { module: node.arguments[0], names: [WHOLE] };
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return { module: node.argument.literal, names: [WHOLE] };
  }
  return undefined;
}

const takings = new WeakMap<ts.SourceFile, Taken[]>();

/**
 * Everything a file takes from another module, however it is written: an
 * import, a re-export, `import(…)`, or a type's `import("…")`. Each file is
 * walked once: a test asks this of a file for every function in it.
 */
export function takenBy(file: ts.SourceFile): readonly Taken[] {
  const taken = takings.get(file) ?? readTakings(file);
  takings.set(file, taken);
  return taken;
}

function readTakings(file: ts.SourceFile): Taken[] {
  return pickNodes(file, (node) => {
    const at = namesAt(node);
    if (at?.module === undefined || !ts.isStringLiteralLike(at.module)) {
      return;
    }
    const from = moduleNamed(file.fileName, at.module.text);
    return at.names.map((names) => ({ from, ...names }));
  }).flat();
}

/**
Whether `expression` is `name` of the module at `from`, under any name the
file gives it: imported, renamed, or read off the whole module.
*/
export function isNameOf(
  expression: ts.Expression,
  taken: readonly Taken[],
  { from, name }: { readonly from: string; readonly name: string },
): boolean {
  const isHeldBy = (local: string, wanted: string): boolean =>
    taken.some(
      (one) => one.from === from && one.local === local && one.name === wanted,
    );
  return ts.isIdentifier(expression)
    ? isHeldBy(expression.text, name)
    : ts.isPropertyAccessExpression(expression) &&
        ts.isIdentifier(expression.expression) &&
        expression.name.text === name &&
        isHeldBy(expression.expression.text, "*");
}

/**
 * Every name and text a file writes in its code: each identifier, each
 * string, each piece of a template and what stands in its holes. Comments
 * are not code. For a rule about who may name a thing at all, an alias or
 * a namespace is no way round it: the name is still written once.
 */
export function wordsIn(file: ts.SourceFile): string[] {
  return pickNodes(file, wordAt);
}

/**
The name or text a node is, for `wordsIn`; undefined for any other node.
*/
export function wordAt(node: ts.Node): string | undefined {
  return ts.isIdentifier(node) ||
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddleOrTemplateTail(node) ||
    ts.isRegularExpressionLiteral(node)
    ? node.text
    : undefined;
}

/**
What a cast, a `!` or a parenthesis is written round.
*/
export function unwrapped(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
    ? unwrapped(expression.expression)
    : expression;
}

/**
 * An array's items: a string's text, any other item as the code writes it,
 * and those of an array spread in place where they stand.
 */
export function itemsOf(array: ts.ArrayLiteralExpression): string[] {
  return array.elements.flatMap((element) => {
    const item = unwrapped(
      ts.isSpreadElement(element) ? element.expression : element,
    );
    if (ts.isSpreadElement(element) && ts.isArrayLiteralExpression(item)) {
      return itemsOf(item);
    }
    return [ts.isStringLiteralLike(item) ? item.text : element.getText()];
  });
}

/**
The last name of what is read or called: `insert` of `db.insert`.
*/
export function lastNameOf(written: ts.Expression): string | undefined {
  const expression = unwrapped(written);
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return ts.isElementAccessExpression(expression) &&
    ts.isStringLiteralLike(expression.argumentExpression)
    ? expression.argumentExpression.text
    : undefined;
}

/**
A member read off something, and the last name of what it is read off.
*/
export interface MemberRead {
  readonly name: string;
  /**
  `""` when it has no name (`(await load()).a`); undefined when the code
  does not say (`({ a }) => a`).
  */
  readonly of: string | undefined;
}

/**
A name as it reads, without the quotes it may be written in.
*/
export function textOf(name: ts.PropertyName | ts.BindingName): string {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name)
    ? name.text
    : name.getText();
}

/**
What an object pattern is matched against: its default, or what it is given.
*/
function sourceOf(
  node: ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement,
): string | undefined {
  if (node.initializer !== undefined) return lastNameOf(node.initializer) ?? "";
  return ts.isBindingElement(node) && node.propertyName !== undefined
    ? textOf(node.propertyName)
    : undefined;
}

/**
 * The members a node reads, however it is written: `a.b`, `a["b"]`, and
 * `{ b } = a` as a variable, a parameter's default, a pattern inside
 * another, or an assignment.
 */
export function membersReadAt(node: ts.Node): MemberRead[] {
  if (
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
  ) {
    const name = lastNameOf(node);
    const of = lastNameOf(node.expression) ?? "";
    return name === undefined ? [] : [{ name, of }];
  }
  if (
    (ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node)) &&
    ts.isObjectBindingPattern(node.name)
  ) {
    const of = sourceOf(node);
    return node.name.elements.map(({ name, propertyName }) => ({
      name: textOf(propertyName ?? name),
      of,
    }));
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isObjectLiteralExpression(node.left)
  ) {
    const of = lastNameOf(node.right) ?? "";
    return node.left.properties.flatMap(({ name }) =>
      name === undefined ? [] : { name: textOf(name), of },
    );
  }
  return [];
}

/**
 * What a file calls the thing `name` names: the name itself, the one an
 * import or a destructuring gives it, and a variable that holds it or
 * drizzle's `alias` of it. Read by name alone, so ask it only of a name
 * the app uses for one thing.
 */
export function namesHolding(file: ts.SourceFile, name: string): Set<string> {
  const names = new Set([name]);
  const isHolding = (value: ts.Expression | undefined): boolean => {
    if (value === undefined) return false;
    if (
      ts.isCallExpression(value) &&
      lastNameOf(value.expression) === "alias"
    ) {
      return isHolding(value.arguments[0]);
    }
    return names.has(lastNameOf(value) ?? "");
  };
  // In source order, so a variable is read after what it is given.
  pickNodes(file, (node): undefined => {
    const isHolder =
      ((ts.isImportSpecifier(node) || ts.isBindingElement(node)) &&
        node.propertyName !== undefined &&
        (ts.isIdentifier(node.propertyName) ||
          ts.isStringLiteral(node.propertyName)) &&
        node.propertyName.text === name) ||
      (ts.isVariableDeclaration(node) && isHolding(node.initializer));
    if (!isHolder || !ts.isIdentifier(node.name)) return;
    names.add(node.name.text);
  });
  return names;
}

/**
The names a top-level statement declares, each with the code behind it.
*/
export function declaredBy(statement: ts.Statement): [string, ts.Node][] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      patternNames(declaration.name).map((name): [string, ts.Node] => [
        name,
        declaration,
      ]),
    );
  }
  if (ts.isExportDeclaration(statement)) {
    return statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
      ? statement.exportClause.elements.map((element) => [
          element.name.text,
          element,
        ])
      : [];
  }
  if (ts.isImportDeclaration(statement)) return [];
  const isNamed =
    (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
    statement.name !== undefined;
  if (isNamed) return [[statement.name.text, statement]];
  const isDefault =
    ts.isExportAssignment(statement) ||
    hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
  return [[isDefault ? "default" : "(on load)", statement]];
}

/**
What a function answers with, less what a function inside it does.
*/
export function answersOf(node: ts.SignatureDeclaration): ts.Expression[] {
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return [node.body];
  const answers: ts.Expression[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isFunctionLike(child)) return;
    if (ts.isReturnStatement(child) && child.expression !== undefined) {
      answers.push(child.expression);
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return answers;
}

/**
Whether a function is called where it is written: `(() => …)()`.
*/
function isCalledInPlace(node: ts.Node): boolean {
  const { parent } = node;
  return ts.isParenthesizedExpression(parent)
    ? isCalledInPlace(parent)
    : ts.isCallExpression(parent) && parent.expression === node;
}

/**
 * Whether a node runs when its file loads: no function holds it, bar one
 * called in place, and it is not a field each instance builds.
 */
export function isRunAtLoad(node: ts.Node): boolean {
  if (ts.isSourceFile(node)) return true;
  const isDeferred =
    (ts.isFunctionLike(node) && !isCalledInPlace(node)) ||
    (ts.isPropertyDeclaration(node) &&
      !hasModifier(node, ts.SyntaxKind.StaticKeyword));
  return !isDeferred && isRunAtLoad(node.parent);
}

export class SourceTree {
  private readonly parsed = new Map<string, ts.SourceFile>();
  private readonly texts: ReadonlyMap<string, string>;

  constructor(texts: Readonly<Record<string, string>>) {
    this.texts = new Map(Object.entries(texts));
  }

  get paths(): string[] {
    return Array.from(this.texts, ([at]) => at);
  }

  /**
  The file at `at`, parsed; undefined when the tree has none.
  */
  file(at: string): ts.SourceFile | undefined {
    const text = this.texts.get(at);
    if (text === undefined) return undefined;
    const file = this.parsed.get(at) ?? parse(at, text);
    this.parsed.set(at, file);
    return file;
  }

  /**
  The file of a module `takenBy` names.
  */
  module(from: string): ts.SourceFile | undefined {
    const at = [".ts", ".tsx", "/index.ts", "/index.tsx"]
      .map((end) => `${from}${end}`)
      .find((candidate) => this.texts.has(candidate));
    return at === undefined ? undefined : this.file(at);
  }

  /**
   * Each file whose text holds `word`, parsed. The word only saves parsing
   * the rest: what the file does with it is the test's to read.
   */
  naming(word: string): ts.SourceFile[] {
    return this.paths
      .filter((at) => this.texts.get(at)?.includes(word) === true)
      .flatMap((at) => this.file(at) ?? []);
  }
}

/**
 * The files a glob finds, less any file Stryker is rewriting
 * (`isInstrumented` says why). A rule that reads the same in a rewritten
 * file says so, and keeps them.
 */
export function treeOf(
  pattern: string,
  isKept: (text: string) => boolean = (text) => !isInstrumented(text),
): SourceTree {
  const texts = globSync(pattern, { withFileTypes: true })
    // A folder can be named like a file: a spec's screenshots are.
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((at) => [at, readFileSync(at, "utf8")] as const)
    .filter(([, text]) => isKept(text));
  return new SourceTree(Object.fromEntries(texts));
}

/**
What the app ships.
*/
export function appTree(): SourceTree {
  return treeOf("src/**/*.{ts,tsx}");
}

/**
A top-level declaration, and the file that holds it.
*/
export interface Found {
  readonly file: ts.SourceFile;
  readonly node: ts.Node;
}

function exportedFrom(
  tree: SourceTree,
  from: string,
  name: string,
  seen: ReadonlySet<string>,
): Found | undefined {
  const file = tree.module(from);
  return file === undefined || seen.has(`${from} ${name}`)
    ? undefined
    : declarationOf(tree, file, name, new Set([...seen, `${from} ${name}`]));
}

/**
 * The declaration behind `name` in `file`, followed through the imports
 * and re-exports that bring it, under whatever name each gives it.
 * Undefined when it is not the app's own, or not at a file's top level.
 */
export function declarationOf(
  tree: SourceTree,
  file: ts.SourceFile,
  name: string,
  seen: ReadonlySet<string> = new Set(),
): Found | undefined {
  const own = file.statements
    .flatMap((statement) => declaredBy(statement))
    .find(
      ([declared, node]) => declared === name && !ts.isExportSpecifier(node),
    );
  if (own !== undefined) return { file, node: own[1] };
  const taken = takenBy(file);
  const named = taken.find(
    ({ local, exported }) => local === name || exported === name,
  );
  return named === undefined
    ? taken
        .filter(({ exported }) => exported === "*")
        .map(({ from }) => exportedFrom(tree, from, name, seen))
        .find((found) => found !== undefined)
    : exportedFrom(tree, named.from, named.name, seen);
}
