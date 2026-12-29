/**
 * What a person reads after the codemod runs (design 373): the uses
 * where a value built on every call costs something, or stops being the
 * same object.
 *
 * - **A value built once an item.** Building a zod object or union costs
 *   20 to 700 µs in workerd and parsing with one about 2, so a schema is
 *   built once a request and passed down. Listed: each loop or iterator's
 *   callback that reaches a converted object, however many functions and
 *   components are between them, since a loop three calls up costs what
 *   one beside the schema does. Tests are left out: what a test repeats,
 *   no runner waits for, and its lines hid the ones that matter.
 * - **An object handed to React.** A prop or a hook argument that was
 *   one object is now a new one each render, which re-runs an effect or
 *   a memo that depends on it.
 *
 * Neither is refused: most are fine, and the fix (hoist the call, or
 * read the value inside the effect) is a hand edit.
 */
import ts from "typescript";

import type { Change } from "./plan";

/**
Array methods that call their callback once an item.
*/
const ITERATORS = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "forEach",
  "from",
  "map",
  "reduce",
  "reduceRight",
  "some",
  "sort",
  "toSorted",
]);

function isLoop(node: ts.Node): boolean {
  return ts.isIterationStatement(node, false);
}

/**
Whether `node` is an argument of a call to an iterator method.
*/
function isIteratorArgument(node: ts.Node): boolean {
  const call = node.parent;
  if (
    !ts.isCallExpression(call) ||
    !call.arguments.some((argument) => argument === node)
  ) {
    return false;
  }
  const callee = call.expression;
  return (
    ts.isPropertyAccessExpression(callee) && ITERATORS.has(callee.name.text)
  );
}

/**
 * What a function is known by where it is called: its own declaration, or
 * the constant or property that holds it. A callback has none.
 */
function holderOf(fn: ts.SignatureDeclaration): ts.Node | undefined {
  if (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) return fn;
  const { parent } = fn;
  return ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)
    ? parent
    : undefined;
}

/**
 * Where a node runs: the named function around it, whether once an item,
 * and, inside a parameter's default, that parameter's place in the list.
 */
interface Setting {
  readonly holder: ts.Node | undefined;
  readonly isRepeated: boolean;
  readonly defaultOf: number | undefined;
}

/**
Whether `node` is what a `for…of` walks, which is read once.
*/
function isWalkedBy(loop: ts.Node, node: ts.Node): boolean {
  return ts.isForOfStatement(loop) && loop.expression === node;
}

/**
 * The setting of `node`, climbing through callbacks to the first function
 * that has a name. It is repeated when a loop's body, or a callback an
 * iterator method is given, lies between them.
 */
function settingOf(node: ts.Node): Setting {
  let isRepeated = isIteratorArgument(node);
  let defaultOf: number | undefined;
  let below = node;
  let at = node.parent;
  while (!ts.isSourceFile(at)) {
    if (isLoop(at) && !isWalkedBy(at, below)) isRepeated = true;
    if (ts.isFunctionLike(at)) {
      const holder = holderOf(at);
      if (holder !== undefined) return { holder, isRepeated, defaultOf };
      if (isIteratorArgument(at)) isRepeated = true;
    }
    if (ts.isParameter(at)) defaultOf = at.parent.parameters.indexOf(at);
    below = at;
    at = at.parent;
  }
  return { holder: undefined, isRepeated, defaultOf };
}

function placeOf(node: ts.Node, root: string): string {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart());
  return `${source.fileName.slice(root.length)}:${String(line + 1)}`;
}

/**
Whether a use calls its function with an argument at `index`.
*/
function doesPass(use: ts.Identifier, index: number): boolean {
  const { parent } = use;
  return (
    ts.isCallExpression(parent) &&
    parent.expression === use &&
    parent.arguments.length > index
  );
}

/**
What an identifier names, through an import.
*/
function declarationOf(
  checker: ts.TypeChecker,
  node: ts.Identifier,
): ts.Declaration | undefined {
  const found = checker.getSymbolAtLocation(node);
  return found === undefined || (found.flags & ts.SymbolFlags.Alias) === 0
    ? found?.valueDeclaration
    : checker.getAliasedSymbol(found).valueDeclaration;
}

/**
Every use of a function, a component included, by what holds it.
*/
function usesOfFunctions(
  checker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
): Map<ts.Node, ts.Identifier[]> {
  const uses = new Map<ts.Node, ts.Identifier[]>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node)) {
      const declaration = declarationOf(checker, node);
      if (declaration !== undefined && declaration !== node.parent) {
        uses.set(declaration, [...(uses.get(declaration) ?? []), node]);
      }
    }
    ts.forEachChild(node, visit);
  };
  for (const source of sources) ts.forEachChild(source, visit);
  return uses;
}

/**
 * The loops that reach `reads`, each with the function it calls to get
 * there (none, for a read in the loop itself). The walk stops at a loop:
 * what is above it only repeats the same fix.
 */
function loopsAbove(
  reads: readonly ts.Identifier[],
  uses: ReadonlyMap<ts.Node, readonly ts.Identifier[]>,
): Map<ts.Identifier, string | undefined> {
  const loops = new Map<ts.Identifier, string | undefined>();
  const seen = new Set<ts.Node>();
  const follow = (use: ts.Identifier, called: string | undefined): void => {
    const { holder, isRepeated, defaultOf } = settingOf(use);
    if (isRepeated) {
      loops.set(use, called);
    } else if (holder !== undefined && !seen.has(holder)) {
      // A default is built only for a caller that leaves it out, so the
      // others are still to be followed from the function's own body.
      if (defaultOf === undefined) seen.add(holder);
      const above = (uses.get(holder) ?? []).filter(
        (next) => defaultOf === undefined || !doesPass(next, defaultOf),
      );
      for (const next of above) follow(next, next.text);
    }
  };
  for (const read of reads) follow(read, undefined);
  return loops;
}

/**
 * Each loop in `sources` that builds a converted object once an item, with
 * the objects it builds. The caller leaves the tests out of `sources`.
 */
export function builtOnceAnItem(
  checker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
  changes: readonly Change[],
  root: string,
): string[] {
  const uses = usesOfFunctions(checker, sources);
  const read = new Set(sources);
  const found = new Map<string, Set<string>>();
  for (const change of changes) {
    if (change.shape !== "value" || !isObject(checker, change)) continue;
    const reads = change.uses
      .filter((use) => ts.isIdentifier(use))
      .filter(
        (use) =>
          !ts.isTypeQueryNode(use.parent) && read.has(use.getSourceFile()),
      );
    for (const [loop, called] of loopsAbove(reads, uses)) {
      const by = called === undefined ? "" : `, through ${called}()`;
      const line = `${placeOf(loop, root)} builds once an item${by}`;
      found.set(line, (found.get(line) ?? new Set()).add(change.builder));
    }
  }
  return [...found].map(([line, builders]) => {
    const calls = [...builders].map((name) => `${name}()`);
    return `${line}: ${calls.join(", ")}`;
  });
}

const PRIMITIVE =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Null;

function isObject(checker: ts.TypeChecker, change: Change): boolean {
  const type = checker.getTypeAtLocation(change.declaration.name);
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) => (part.flags & PRIMITIVE) === 0);
}

function isHookCall(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^use[A-Z]/u.test(node.expression.text)
  );
}

/**
What a value passes through whole on its way somewhere: a property or
an entry of a literal, a spread, a wrapper that changes only its type.
*/
const CARRIES: readonly ((node: ts.Node) => boolean)[] = [
  ts.isPropertyAssignment,
  ts.isShorthandPropertyAssignment,
  ts.isSpreadAssignment,
  ts.isSpreadElement,
  ts.isObjectLiteralExpression,
  ts.isArrayLiteralExpression,
  ts.isParenthesizedExpression,
  ts.isAsExpression,
  ts.isSatisfiesExpression,
  ts.isNonNullExpression,
];

const FALLS_BACK = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
]);

/**
 * Whether `parent` hands `node` on as its own value, or as part of it: a
 * carrier above, a branch of a conditional, or a side of `??` or `||`.
 */
function doesCarry(parent: ts.Node, node: ts.Node): boolean {
  if (ts.isConditionalExpression(parent)) return parent.condition !== node;
  return ts.isBinaryExpression(parent)
    ? FALLS_BACK.has(parent.operatorToken.kind)
    : CARRIES.some((isCarrier) => isCarrier(parent));
}

/**
 * Whether `parent` is where React takes `node`: a prop's value, a
 * spread of props, or an argument of a hook.
 */
function doesTake(parent: ts.Node, node: ts.Node): boolean {
  return ts.isJsxExpression(parent)
    ? ts.isJsxAttribute(parent.parent)
    : ts.isJsxSpreadAttribute(parent) ||
        (isHookCall(parent) && parent.expression !== node);
}

/**
 * Whether a use hands its value to React, whole or inside a literal: a
 * prop, a hook's argument, an entry of a hook's dependency list, or a
 * property of a hook's options (`useFormSubmit({ schema: X })`).
 */
function isHandedToReact(use: ts.Identifier): boolean {
  let at: ts.Node = use;
  while (!doesTake(at.parent, at)) {
    if (!doesCarry(at.parent, at)) return false;
    at = at.parent;
  }
  return true;
}

/**
Each place a converted object is handed to React, new on every render.
*/
export function objectsHandedToReact(
  checker: ts.TypeChecker,
  changes: readonly Change[],
  root: string,
): string[] {
  return changes
    .filter((change) => change.shape === "value" && isObject(checker, change))
    .flatMap((change) =>
      change.uses
        .filter((use) => ts.isIdentifier(use) && isHandedToReact(use))
        .map(
          (use) =>
            `${placeOf(use, root)} ${change.builder}() is a new object each render`,
        ),
    );
}
