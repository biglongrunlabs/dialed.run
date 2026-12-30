/**
 * How a table is written, read from the code: the chain a drizzle write
 * starts (`db.update(t).set(…).where(…)`), and SQL text that names the
 * table (#1663, design 506).
 */
import ts from "typescript";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { lastNameOf, type SourceTree } from "./source-tree";

/**
One call in a chain: `set` and what it is given.
*/
export interface Link {
  readonly name: string;
  readonly given: ts.CallExpression["arguments"];
}

/**
The method a call calls (`update` in `db.update(t)`), or undefined.
*/
export function methodOf(call: ts.CallExpression): string | undefined {
  return ts.isPropertyAccessExpression(call.expression) ||
    ts.isElementAccessExpression(call.expression)
    ? lastNameOf(call.expression)
    : undefined;
}

/**
The calls that follow `start` in its chain, in order.
*/
export function chainFrom(start: ts.CallExpression): Link[] {
  const links: Link[] = [];
  let at: ts.CallExpression = start;
  while (
    (ts.isPropertyAccessExpression(at.parent) ||
      ts.isElementAccessExpression(at.parent)) &&
    ts.isCallExpression(at.parent.parent)
  ) {
    at = at.parent.parent;
    links.push({ name: methodOf(at) ?? "", given: at.arguments });
  }
  return links;
}

/**
 * Each file that writes a table in SQL text, once for each string or
 * template that does: `update` or `into`, then the table's name, quoted or
 * not, or the table itself in a hole.
 *
 * `\u{60}` is a backtick. A bare one in a regex makes TypeScript's quick
 * import scan read the rest of the file as template text, and the gate's
 * import tracing then gives up on it (guardrails #481).
 */
export function textWritesIn(
  tree: SourceTree,
  { table, inSql }: { readonly table: string; readonly inSql: string },
): string[] {
  const write = new RegExp(
    String.raw`\b(?:update(?:\s+or\s+\w+)?|into)\s+(?:\$\{\s*(?:\w+\.)?${table}\s*\}|(?:\w+\.)?[\u{60}"'\[\\]*${inSql}\b)`,
    "iu",
  );
  const files = new Set([...tree.naming(table), ...tree.naming(inSql)]);
  return [...files].flatMap((file) =>
    pickNodes(file, (node) =>
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      write.test(node.getText())
        ? file.fileName
        : undefined,
    ),
  );
}
