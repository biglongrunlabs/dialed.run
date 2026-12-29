import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, lastNameOf, SourceTree } from "./source-tree";

/**
 * Change password goes through the server (register R-124, D-98), where the
 * per-runner count on tries at the current password can see it. Better
 * Auth's client has a `changePassword` of its own, which posts straight
 * to the endpoint: its limiter counts HTTP requests, never this runner's
 * tries, so a call to it from anywhere in `src/` would reopen the gap.
 *
 * The client is loaded on demand and handed about (`credentials.ts`), so
 * this does not ask what the client is called. It asks what
 * `changePassword` is read off, and only the server's `auth.api` may be
 * it. The endpoint itself is `password-change-is-server-side.test.ts`'s.
 * (Its path is not looked for: the server's breach screen names it, and a
 * raw URL is a lint error.)
 */
const CHANGE = "changePassword";

function isServerApi(value: ts.Expression | undefined): boolean {
  return value !== undefined && lastNameOf(value) === "api";
}

/**
Whether a node reads `changePassword` off anything but `auth.api`.
*/
function isClientChange(node: ts.Node): boolean {
  if (
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
  ) {
    return lastNameOf(node) === CHANGE && !isServerApi(node.expression);
  }
  if (!ts.isVariableDeclaration(node)) return false;
  return (
    ts.isObjectBindingPattern(node.name) &&
    node.name.elements.some(
      ({ name, propertyName }) => (propertyName ?? name).getText() === CHANGE,
    ) &&
    !isServerApi(node.initializer)
  );
}

function callersIn(tree: SourceTree): string[] {
  return tree
    .naming(CHANGE)
    .filter(
      (file) =>
        pickNodes(file, (node) => isClientChange(node) || undefined).length > 0,
    )
    .map((file) => file.fileName);
}

describe("Change password is the server's (R-124)", () => {
  it("calls Better Auth's change only from the server, never the client", () => {
    const app = appTree();
    expect(app.paths.length).toBeGreaterThan(300);
    expect(callersIn(app)).toStrictEqual([]);
  });

  it.each([
    "await authClient.changePassword({ currentPassword });",
    "const client = await loadAuthClient();\nawait client.changePassword(input);",
    'const loaded = await import("./auth-client");\nawait loaded.authClient.changePassword(input);',
    "const { changePassword } = await loadAuthClient();",
    "const { changePassword: change } = authClient;",
    'await authClient["changePassword"](input);',
  ])("would catch %j", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(callersIn(tree)).toStrictEqual(["src/planted.ts"]);
  });

  it.each([
    "await auth.api.changePassword({ body, headers });",
    "const { changePassword } = auth.api;",
    "// authClient.changePassword skips the count",
    "interface Api { readonly changePassword: () => Promise<void>; }",
    "schema: changePasswordSchema(),",
  ])("leaves %j", (source) => {
    const tree = new SourceTree({ "src/planted.ts": source });
    expect(callersIn(tree)).toStrictEqual([]);
  });
});
