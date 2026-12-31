/**
 * The app's doors, parsed: each server function (`createServerFn`) and
 * each route handler (`server.handlers`), by the name the architecture
 * tests' tables give it (`closet/functions.ts listItemsFn`,
 * `routes/api/auth/$.ts POST`), with what its own code names and calls
 * (#1663, design 506).
 *
 * A name is read as its module exports it, whatever the file calls it, and
 * a comment, a string or the declaration beside it is never a door's code.
 * A call inside a template's hole is.
 *
 * It reads a door's own code and no further: a gate asked inside a helper
 * the door calls is not seen, so the door does not count as gated.
 */
import ts from "typescript";

import {
  declaredBy,
  lastNameOf,
  type SourceTree,
  type Taken,
  takenBy,
  unwrapped,
} from "./source-tree";

/**
A call (or a `new`) in a door's code.
*/
export interface Call {
  /**
  What it calls, as its module exports it: `get` of `headers.get(…)`;
  `(unnamed)` when it has no name.
  */
  readonly name: string;
  /**
  The module the file takes it from; undefined for a method or the file's
  own.
  */
  readonly from: string | undefined;
  readonly node: ts.Node;
}

export interface Door {
  readonly name: string;
  readonly file: ts.SourceFile;
  readonly code: ts.Node;
  /**
  Every name its code writes.
  */
  readonly names: readonly string[];
  readonly calls: readonly Call[];
  /**
  `GET`, `POST`…; undefined when a server function's code doesn't say.
  */
  readonly method: string | undefined;
}

function calleeOf(node: ts.Node): ts.Expression | undefined {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    return node.expression;
  }
  return ts.isTaggedTemplateExpression(node) ? node.tag : undefined;
}

/**
What a callee is, through the file's imports.
*/
function calledAt(
  node: ts.Node,
  callee: ts.Expression,
  taken: readonly Taken[],
): Call {
  const written = unwrapped(callee);
  const name = lastNameOf(written) ?? "(unnamed)";
  const heldBy = (local: string) => taken.find((one) => one.local === local);
  if (ts.isIdentifier(written)) {
    const one = heldBy(name);
    return { name: one?.name ?? name, from: one?.from, node };
  }
  const whole =
    ts.isPropertyAccessExpression(written) &&
    ts.isIdentifier(written.expression)
      ? heldBy(written.expression.text)
      : undefined;
  return { name, from: whole?.name === "*" ? whole.from : undefined, node };
}

/**
The names `code` writes and the calls it makes, in source order.
*/
export function readCode(
  file: ts.SourceFile,
  code: ts.Node,
): Pick<Door, "names" | "calls"> {
  const taken = takenBy(file);
  const names: string[] = [];
  const calls: Call[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const one = taken.find(({ local }) => local === node.text);
      names.push(one === undefined || one.name === "*" ? node.text : one.name);
    }
    if (ts.isElementAccessExpression(node)) names.push(lastNameOf(node) ?? "");
    const callee = calleeOf(node);
    if (callee !== undefined) calls.push(calledAt(node, callee, taken));
    ts.forEachChild(node, visit);
  };
  visit(code);
  return { names, calls };
}

/**
The value an object literal gives `name`; undefined when it gives none.
*/
export function valueOf(
  object: ts.Expression | undefined,
  name: string,
): ts.Expression | undefined {
  return object === undefined || !ts.isObjectLiteralExpression(object)
    ? undefined
    : object.properties
        .filter((member) => ts.isPropertyAssignment(member))
        .find((member) => nameOfMember(member) === name)?.initializer;
}

/**
The name an object literal's member gives; empty for a spread.
*/
export function nameOfMember({ name }: ts.ObjectLiteralElementLike): string {
  if (name === undefined) return "";
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name)
    ? name.text
    : name.getText();
}

/**
The text of a plain string, or undefined.
*/
export function textOf(value: ts.Expression | undefined): string | undefined {
  if (value === undefined) return undefined;
  const written = unwrapped(value);
  return ts.isStringLiteralLike(written) ? written.text : undefined;
}

/**
One `createServerFn` call and what is chained on it: `validator`, `handler`.
*/
export interface Builder {
  readonly file: ts.SourceFile;
  readonly options: readonly ts.Expression[];
  readonly chain: readonly { name: string; given: readonly ts.Expression[] }[];
}

function chainOn(call: ts.Node): Builder["chain"] {
  const { parent } = call;
  if (
    !ts.isPropertyAccessExpression(parent) ||
    !ts.isCallExpression(parent.parent)
  ) {
    return [];
  }
  return [
    { name: parent.name.text, given: parent.parent.arguments },
    ...chainOn(parent.parent),
  ];
}

/**
Each `createServerFn` call among a door's.
*/
export function buildersIn({
  file,
  calls,
}: Pick<Door, "file" | "calls">): Builder[] {
  return calls.flatMap(({ name, node }) =>
    name === "createServerFn"
      ? {
          file,
          options: ts.isCallExpression(node) ? node.arguments : [],
          chain: chainOn(node),
        }
      : [],
  );
}

function shortPath(at: string): string {
  return at.replace(/^src\/(?:modules\/)?/u, "");
}

/**
Each top-level declaration that makes a server function, in any file.
*/
export function serverFunctionsIn(tree: SourceTree): Door[] {
  return tree.naming("createServerFn").flatMap((file) =>
    file.statements
      .flatMap((statement) => declaredBy(statement))
      .flatMap(([name, code]) => {
        const read = readCode(file, code);
        const [builder] = buildersIn({ file, ...read });
        return builder === undefined
          ? []
          : {
              name: `${shortPath(file.fileName)} ${name}`,
              file,
              code,
              ...read,
              method: textOf(valueOf(builder.options[0], "method")),
            };
      }),
  );
}

const METHODS = new Set([
  "ANY",
  "DELETE",
  "GET",
  "HEAD",
  "OPTIONS",
  "PATCH",
  "POST",
  "PUT",
]);

/**
 * Each route handler, by its file and method. Handlers that are not
 * written out in the route (a variable, a spread, a call's answer) are one
 * door named for what is written there, which no table has a row for.
 */
export function routeHandlersIn(tree: SourceTree): Door[] {
  return tree
    .naming("handlers")
    .filter(({ fileName }) => fileName.startsWith("src/routes/"))
    .flatMap((file) =>
      handlersIn(file).map(({ method, code }) => ({
        name: `${shortPath(file.fileName)} ${method}`,
        file,
        code,
        ...readCode(file, code),
        method,
      })),
    );
}

function handlersIn(file: ts.SourceFile): { method: string; code: ts.Node }[] {
  const found: { method: string; code: ts.Node }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isObjectLiteralElementLike(node) &&
      nameOfMember(node) === "handlers"
    ) {
      const value = ts.isPropertyAssignment(node)
        ? unwrapped(node.initializer)
        : node;
      const members = ts.isObjectLiteralExpression(value)
        ? [...value.properties]
        : [value];
      for (const code of members) {
        const name = ts.isObjectLiteralElementLike(code)
          ? nameOfMember(code)
          : "";
        found.push({ method: METHODS.has(name) ? name : code.getText(), code });
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/**
 * The gate a door may hand on rather than call: account's own functions
 * take it as a dependency and ask it inside (`checkPassword`).
 */
const HANDED_ON = "checkCurrentPassword";

/**
The gates that ask for a session and not for a confirmed address.
*/
const SIGNED_IN_GATES = [
  "requireUserId",
  "requireUserIdBeforeTerms",
  "requireSignedInSince",
  "requireUserIdWhileLeaving",
  HANDED_ON,
];

const GATES = [
  "requireAdmin",
  "verifiedUserId",
  "optionalVerifiedUserId",
  ...SIGNED_IN_GATES,
];

/**
What a door's code says, without where it is.
*/
export type Code = Pick<Door, "calls" | "names">;

/**
Whether a door calls `name`, or hands on the one gate that may be.
*/
export function doesAsk({ calls, names }: Code, name: string): boolean {
  return (
    calls.some((call) => call.name === name) ||
    (name === HANDED_ON && names.includes(name))
  );
}

/**
 * The verification class a door's code says it is (D-113; the classes are
 * `verification-class`'s). A route handler's session read
 * (`sessionFromRequest`) counts as signed-in unless it is only an optional
 * one (`optionalUserIdFrom`).
 *
 * A gate named and never called asks nothing by itself, so such a door is
 * `names … uncalled`, which is no class anything may have.
 */
export function classOf(code: Code): string {
  const uncalled = GATES.find(
    (gate) => code.names.includes(gate) && !doesAsk(code, gate),
  );
  if (uncalled !== undefined) return `names ${uncalled} uncalled`;
  const isVerified = doesAsk(code, "verifiedUserId");
  if (doesAsk(code, "requireAdmin")) {
    return isVerified ? "admin" : "admin-unconfirmed";
  }
  if (isVerified) return "verified";
  if (doesAsk(code, "optionalVerifiedUserId")) return "verified-viewer";
  const hasSessionRead =
    doesAsk(code, "sessionFromRequest") && !doesAsk(code, "optionalUserIdFrom");
  return hasSessionRead || SIGNED_IN_GATES.some((gate) => doesAsk(code, gate))
    ? "unconfirmed"
    : "sessionless";
}
