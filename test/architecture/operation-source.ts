/**
 * The app's API's operation rows, parsed from where they are written
 * (`src/modules/api/operation-rows.ts`): `operations()` itself needs the
 * Worker's bindings, so a test in plain Node reads the source.
 */
import ts from "typescript";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { textOf, valueOf } from "./server-functions";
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

/**
 * The gate a row's code names: its own `gate`, or that of a helper spread
 * into it (`...ownRead()`), followed to what the helper answers.
 */
function gateOf(tree: SourceTree, { file, node }: Found): string | undefined {
  const written = ts.isExpression(node) ? unwrapped(node) : node;
  const parts = (nodes: readonly ts.Node[], home = file) =>
    nodes
      .map((part) => gateOf(tree, { file: home, node: part }))
      .find((gate) => gate !== undefined);
  if (ts.isFunctionLike(written)) return parts(answersOf(written));
  if (ts.isObjectLiteralExpression(written)) {
    const spread = written.properties.filter((member) =>
      ts.isSpreadAssignment(member),
    );
    return (
      textOf(valueOf(written, "gate")) ??
      parts(spread.map(({ expression }) => expression))
    );
  }
  if (!ts.isCallExpression(written) || !ts.isIdentifier(written.expression)) {
    return undefined;
  }
  const helper = declarationOf(tree, file, written.expression.text);
  return helper === undefined ? undefined : parts([helper.node], helper.file);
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
        ? [[id, gateOf(tree, { file, node: node.arguments[0] }) ?? "unread"]]
        : [],
    ),
  );
}
