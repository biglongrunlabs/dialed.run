/**
 * What a server function's input is parsed by, and whether that schema
 * holds a field, read from the code (#1663, design 506): `verification-class`
 * asks it of each POST whose row names a schema and a field.
 *
 * A schema is read through what it is built from: `.extend`, a spread
 * `.shape`, a builder called for it, one re-exported under another name.
 * What `.omit` takes away, or `.pick` leaves behind, is not in it, and a
 * union holds a field only when each of its options does.
 */
import ts from "typescript";

import {
  buildersIn,
  type Door,
  nameOfMember,
  readCode,
} from "./server-functions";
import {
  answersOf,
  declarationOf,
  type Found,
  type SourceTree,
  takenBy,
  unwrapped,
} from "./source-tree";

/**
The name `schema` or `schema()` is held by in `schema.parse(…)`.
*/
function parsedAt(node: ts.Node): ts.Identifier | undefined {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  ) {
    return undefined;
  }
  const receiver = unwrapped(node.expression.expression);
  const schema =
    ts.isCallExpression(receiver) && receiver.arguments.length === 0
      ? receiver.expression
      : receiver;
  return ts.isIdentifier(schema) ? schema : undefined;
}

/**
The schema called `name` that `code` parses, or undefined.
*/
function parsedIn(
  tree: SourceTree,
  { file, node }: Found,
  name: string,
): Found | undefined {
  const taken = takenBy(file);
  const local = readCode(file, node)
    .calls.filter((call) => call.name === "parse")
    .map((call) => parsedAt(call.node)?.text)
    .find(
      (text) =>
        text !== undefined &&
        (taken.find((one) => one.local === text)?.name ?? text) === name,
    );
  return local === undefined ? undefined : declarationOf(tree, file, local);
}

/**
 * The schema called `name` that a door parses: in its own code, or in the
 * named validator it passes whole (`.validator(photoUploadFrom)`), whose
 * code parses it.
 */
export function schemaParsedBy(
  tree: SourceTree,
  door: Door,
  name: string,
): Found | undefined {
  const validators = buildersIn(door)
    .flatMap(({ chain }) => chain)
    .filter((link) => link.name === "validator")
    .flatMap(({ given }) => given)
    .filter((given) => ts.isIdentifier(given))
    .map((given) => declarationOf(tree, door.file, given.text))
    .filter((found) => found !== undefined);
  return [{ file: door.file, node: door.code }, ...validators]
    .map((found) => parsedIn(tree, found, name))
    .find((schema) => schema !== undefined);
}

function hasMember(given: ts.Node | undefined, field: string): boolean {
  return (
    given !== undefined &&
    ts.isObjectLiteralExpression(given) &&
    given.properties.some((member) => nameOfMember(member) === field)
  );
}

/**
What a schema's code is built from, less what it takes away.
*/
function partsOf(node: ts.Node, field: string): readonly ts.Node[] {
  if (ts.isVariableDeclaration(node)) {
    return node.initializer === undefined ? [] : [node.initializer];
  }
  if (ts.isFunctionLike(node)) return answersOf(node);
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties
      .filter((member) => ts.isSpreadAssignment(member))
      .map(({ expression }) => expression);
  }
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === "shape" ? [node.expression] : [];
  }
  if (!ts.isCallExpression(node)) return [];
  const method = ts.isPropertyAccessExpression(node.expression)
    ? node.expression
    : undefined;
  const isTakenAway =
    (method?.name.text === "omit" && hasMember(node.arguments[0], field)) ||
    (method?.name.text === "pick" && !hasMember(node.arguments[0], field));
  if (isTakenAway) return [];
  return [
    method?.expression ?? node.expression,
    // A refinement's function is no part of the shape.
    ...node.arguments.filter((given) => !ts.isFunctionLike(given)),
  ];
}

/**
Whether the schema at `found` holds `field`.
*/
export function doesDeclare(
  tree: SourceTree,
  { file, node }: Found,
  field: string,
  seen: ReadonlySet<ts.Node> = new Set(),
): boolean {
  if (seen.has(node)) return false;
  const next = new Set([...seen, node]);
  if (ts.isIdentifier(node)) {
    const found = declarationOf(tree, file, node.text);
    return found !== undefined && doesDeclare(tree, found, field, next);
  }
  const isHeldBy = (part: ts.Node) =>
    doesDeclare(tree, { file, node: part }, field, next);
  const written = ts.isExpression(node) ? unwrapped(node) : node;
  // A union's options: a press parsed by one that lacks the field lacks it.
  return ts.isArrayLiteralExpression(written)
    ? written.elements.length > 0 &&
        written.elements.every((option) => isHeldBy(option))
    : hasMember(written, field) ||
        partsOf(written, field).some((part) => isHeldBy(part));
}
