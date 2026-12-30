/**
 * Whether code is written the way a test says, whatever its spacing, its
 * comments and the names its file gives what it imports (#1663, design
 * 506). For wiring a test can't run: `src/server.ts` and `src/start.ts`
 * pull the framework's own entries, so nothing can import them.
 */
import ts from "typescript";

import { parse } from "../../scripts/diagrams/syntax";
import { takenBy, unwrapped } from "./source-tree";

/**
A name as its own module exports it, whatever this file calls it.
*/
function nameAt(node: ts.Identifier): string {
  const { parent } = node;
  const isMember =
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent)) &&
    parent.name === node;
  const taken = isMember
    ? undefined
    : takenBy(node.getSourceFile()).find(({ local }) => local === node.text);
  return taken === undefined || taken.name === "*" ? node.text : taken.name;
}

function partsOf(node: ts.Node): ts.Node[] {
  const parts: ts.Node[] = [];
  ts.forEachChild(node, (part) => {
    parts.push(part);
  });
  return parts;
}

function isSame(one: ts.Node, other: ts.Node): boolean {
  if (one.kind !== other.kind) return false;
  if (ts.isIdentifier(one) && ts.isIdentifier(other)) {
    return nameAt(one) === nameAt(other);
  }
  const parts = partsOf(one);
  const others = partsOf(other);
  if (parts.length === 0 && others.length === 0) {
    // A string is its text, whichever quotes it is in.
    const isText = ts.isStringLiteralLike(one) && ts.isStringLiteralLike(other);
    return isText ? one.text === other.text : one.getText() === other.getText();
  }
  return (
    parts.length === others.length &&
    parts.every((part, at) => {
      const beside = others[at];
      return beside !== undefined && isSame(part, beside);
    })
  );
}

/**
The statements a test writes, read as a function's: `await (…)` is a call
outside one.
*/
function statementsOf(as: string): readonly ts.Statement[] {
  const [holder] = parse("wanted.ts", `async () => {${as}\n}`).statements;
  const written =
    holder !== undefined && ts.isExpressionStatement(holder)
      ? holder.expression
      : undefined;
  return written !== undefined &&
    ts.isArrowFunction(written) &&
    ts.isBlock(written.body)
    ? written.body.statements
    : [];
}

/**
Whether some code's statements are these, in this order, and no others.
*/
export function areWritten(
  statements: readonly ts.Statement[],
  as: string,
): boolean {
  const wanted = statementsOf(as);
  if (wanted.length === 0) throw new Error(`can't read ${as}`);
  return (
    statements.length === wanted.length &&
    statements.every((statement, at) => {
      const beside = wanted[at];
      return beside !== undefined && isSame(statement, beside);
    })
  );
}

/**
Whether an expression is written as `as`.
*/
export function isWritten(node: ts.Node | undefined, as: string): boolean {
  // In parentheses, or an object would be read as a block.
  const [statement] = statementsOf(`(${as});`);
  const wanted =
    statement !== undefined && ts.isExpressionStatement(statement)
      ? unwrapped(statement.expression)
      : undefined;
  if (wanted === undefined) throw new Error(`can't read ${as}`);
  return node !== undefined && isSame(node, wanted);
}

/**
 * Each of `names` the file doesn't take from the module it should: another
 * module's function of the same name would read just as well.
 */
export function wronglyTaken(
  file: ts.SourceFile,
  from: Readonly<Record<string, readonly string[]>>,
): string[] {
  const taken = takenBy(file);
  return Object.entries(from).flatMap(([module, names]) =>
    names
      .filter(
        (name) =>
          taken.every((one) => !(one.name === name && one.from === module)) ||
          taken.some((one) => one.name === name && one.from !== module),
      )
      .map((name) => `${name} is not taken from ${module}`),
  );
}
