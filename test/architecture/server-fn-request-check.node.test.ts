import ts from "typescript";
import { describe, expect, it } from "vitest";

import { isWritten, wronglyTaken } from "./as-written";
import { heldBy } from "./routes";
import { nameOfMember } from "./server-functions";
import {
  answersOf,
  declaredBy,
  SourceTree,
  treeOf,
  unwrapped,
  wordsIn,
} from "./source-tree";

/**
 * **A server function answers only this app's own pages, and a payload
 * carries data, never a server function** (SA-M1, SA-M25, design 230).
 *
 * `src/start.ts` cannot be imported by a test (it pulls the framework's
 * entries), so its wiring is read from its code. The behaviour, a foreign
 * `Sec-Fetch-Site` answered 403 on GET and POST, is
 * `e2e/auth/server-fn-origin.spec.ts`'s.
 */
const START = "src/start.ts";
const VITE = "vite.config.ts";

/**
The filter reads the handler alone, so every method is checked.
*/
const CSRF =
  'createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" })';
const REFUSES = "createSerializationAdapter(refuseServerFnArgument)";

/**
The options `startInstance` always gives the framework, by name.
*/
function optionsIn(file: ts.SourceFile): Map<string, ts.Expression> {
  const instance = file.statements
    .flatMap((statement) => declaredBy(statement))
    .find(([name]) => name === "startInstance")?.[1];
  const made =
    instance !== undefined && ts.isVariableDeclaration(instance)
      ? instance.initializer
      : undefined;
  if (
    made === undefined ||
    !ts.isCallExpression(made) ||
    made.expression.getText() !== "createStart"
  ) {
    return new Map();
  }
  const [give] = made.arguments;
  const answers =
    give !== undefined && ts.isArrowFunction(give) ? answersOf(give) : [];
  const [options] = answers.map((answer) => unwrapped(answer));
  // One answer, all written out: a spread could bring another list.
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return new Map();
  }
  const given = options.properties.filter((one) =>
    ts.isPropertyAssignment(one),
  );
  return new Map(
    answers.length === 1 && given.length === options.properties.length
      ? given.map((one) => [nameOfMember(one), one.initializer])
      : [],
  );
}

function listIn(value: ts.Expression | undefined): readonly ts.Expression[] {
  return value !== undefined && ts.isArrayLiteralExpression(value)
    ? value.elements
    : [];
}

function wrongInStart(tree: SourceTree): string[] {
  const file = tree.file(START);
  if (file === undefined) return ["src/start.ts is not there"];
  const wrong = wronglyTaken(file, {
    "@tanstack/react-start": ["createCsrfMiddleware", "createStart"],
    "@tanstack/react-router": ["createSerializationAdapter"],
    "src/lib/refuse-server-fn-argument": ["refuseServerFnArgument"],
  });
  const options = optionsIn(file);
  const [check, ...others] = listIn(options.get("requestMiddleware"));
  if (
    check === undefined ||
    others.length > 0 ||
    !isWritten(heldBy(check), CSRF)
  ) {
    wrong.push("the CSRF check is not the request middleware");
  }
  const [first] = listIn(options.get("serializationAdapters"));
  if (!isWritten(first, REFUSES)) {
    wrong.push("the refusing adapter is not first");
  }
  return wrong;
}

function isWarningOn(tree: SourceTree): boolean {
  const file = tree.file(VITE);
  return (
    file !== undefined &&
    wordsIn(file).every(
      (word) => !word.includes("disableCsrfMiddlewareWarning"),
    )
  );
}

function viteWith(code: string): SourceTree {
  return new SourceTree({ [VITE]: code });
}

const TREE = treeOf(START);

describe("src/start.ts", () => {
  it("checks each server function's request, and refuses a function in a payload before anything else", () => {
    expect(wrongInStart(TREE)).toStrictEqual([]);
  });

  const filter = 'ctx.handlerType === "serverFn"';
  it.each([
    ["the check left out", "[csrfMiddleware]", "[]"],
    ["another before it", "[csrfMiddleware]", "[first, csrfMiddleware]"],
    [
      "some methods let through",
      filter,
      `${filter} && ctx.request.method === "POST"`,
    ],
    ["another handler", filter, 'ctx.handlerType === "router"'],
    [
      "a filter that is never true",
      `({\n  filter: (ctx) => ${filter},\n})`,
      `({ filter: (ctx) => ${filter}, ...others })`,
    ],
    [
      "the check in options nothing is given",
      "createStart(() => ({",
      "createStart(() => ({})); export const unused = ((() => ({",
    ],
    [
      "the options in one case of two",
      "createStart(() => ({",
      "createStart(() => isOff ? {} : ({",
    ],
    [
      "a list spread over them",
      "  functionMiddleware: [statementScrub],",
      "  ...others,",
    ],
    [
      "another module's check",
      'import { createCsrfMiddleware, createStart } from "@tanstack/react-start";',
      'import { createStart } from "@tanstack/react-start"; import { createCsrfMiddleware } from "./lib/mine";',
    ],
    [
      "an adapter before the refusing one",
      "    createSerializationAdapter(refuseServerFnArgument),\n    createSerializationAdapter(signalAdapter),",
      "    createSerializationAdapter(signalAdapter),\n    createSerializationAdapter(refuseServerFnArgument),",
    ],
  ])("refuses %s", (_name, from, to) => {
    const text = TREE.file(START)?.text ?? "";
    expect(text.split(from)).toHaveLength(2);
    const changed = new SourceTree({ [START]: text.replace(from, () => to) });
    expect(wrongInStart(changed)).not.toStrictEqual([]);
  });
});

describe("vite.config.ts", () => {
  it("leaves the framework's missing-middleware warning on", () => {
    expect(isWarningOn(treeOf(VITE))).toBe(true);
  });

  it("would notice it turned off, and not a comment about it", () => {
    expect(
      isWarningOn(viteWith("start({ disableCsrfMiddlewareWarning: true })")),
    ).toBe(false);
    expect(isWarningOn(viteWith("// disableCsrfMiddlewareWarning"))).toBe(true);
  });
});
