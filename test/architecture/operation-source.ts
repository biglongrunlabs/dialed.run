/**
 * The app's API's operation rows, parsed from where they are written
 * (`src/modules/api/operation-rows.ts`): `operations()` itself needs the
 * Worker's bindings, so a test in plain Node reads the source.
 */
import ts from "typescript";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { nameOfMember, textOf, valueOf } from "./server-functions";
import {
  answersOf,
  declarationOf,
  type Found,
  lastNameOf,
  type SourceTree,
  unwrapped,
} from "./source-tree";

const ROWS = "src/modules/api/operation-rows.ts";

const BUILDERS = new Set([
  "openOperation",
  "sessionOperation",
  "tokenOperation",
]);

/**
Each row's builder call, by the row's id.
*/
export function operationRowsIn(tree: SourceTree): ReadonlyMap<string, Found> {
  const file = tree.file(ROWS);
  if (file === undefined) return new Map();
  return new Map(
    pickNodes(file, (node) => {
      const isRow =
        ts.isCallExpression(node) &&
        BUILDERS.has(lastNameOf(node.expression) ?? "");
      if (!isRow) return;
      const id = textOf(valueOf(node.arguments[0], "id"));
      return id === undefined ? undefined : ([id, { file, node }] as const);
    }),
  );
}

const UNREAD = "unread";

/**
The one gate a list of places gives: none, or `unread` when more than one
does.
*/
function onlyOf(gates: readonly (string | undefined)[]): string | undefined {
  const given = gates.filter((gate) => gate !== undefined);
  return given.length > 1 ? UNREAD : given[0];
}

/**
What a helper's answers all say; `unread` when they differ or there are none.
*/
function agreedOf(gates: readonly (string | undefined)[]): string | undefined {
  return new Set(gates).size === 1 ? gates[0] : UNREAD;
}

/**
 * The gate an object's code gives: its own `gate`, or that of a helper
 * spread into it (`...ownRead()`), followed to what the helper answers.
 * Undefined when it gives none.
 *
 * The last of two places wins when it runs, so a gate is read only where
 * exactly one place gives it. Anything this can't follow could hold a gate,
 * so it is `unread`, which is less than any gate a function asks.
 */
function gateOf(
  tree: SourceTree,
  { file, node }: Found,
  seen: ReadonlySet<ts.Node> = new Set(),
): string | undefined {
  if (seen.has(node)) return UNREAD;
  const within = (part: ts.Node, home = file) =>
    gateOf(tree, { file: home, node: part }, new Set([...seen, node]));
  const written = ts.isExpression(node) ? unwrapped(node) : node;
  if (ts.isFunctionLike(written)) {
    return agreedOf(answersOf(written).map((answer) => within(answer)));
  }
  if (ts.isObjectLiteralExpression(written)) {
    return onlyOf(
      written.properties.map((member) => {
        if (ts.isSpreadAssignment(member)) return within(member.expression);
        if (ts.isComputedPropertyName(member.name)) return UNREAD;
        if (nameOfMember(member) !== "gate") return;
        return ts.isPropertyAssignment(member)
          ? (textOf(member.initializer) ?? UNREAD)
          : UNREAD;
      }),
    );
  }
  if (!ts.isCallExpression(written) || !ts.isIdentifier(written.expression)) {
    return UNREAD;
  }
  const helper = declarationOf(tree, file, written.expression.text);
  return helper === undefined ? UNREAD : within(helper.node, helper.file);
}

/**
Each session row's gate, by its id; `unread` when its code doesn't say.
*/
export function sessionGatesIn(tree: SourceTree): Record<string, string> {
  return Object.fromEntries(
    [...operationRowsIn(tree)].flatMap(([id, { file, node }]) =>
      ts.isCallExpression(node) &&
      lastNameOf(node.expression) === "sessionOperation" &&
      node.arguments[0] !== undefined
        ? [[id, gateOf(tree, { file, node: node.arguments[0] }) ?? UNREAD]]
        : [],
    ),
  );
}
