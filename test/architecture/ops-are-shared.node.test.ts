import ts from "typescript";
import { describe, expect, it } from "vitest";

import { OPERATION_MIRRORS, type Mirror } from "./api-parity-lists";
import { operationRowsIn } from "./operation-source";
import {
  type Call,
  type Door,
  readCode,
  routeHandlersIn,
  serverFunctionsIn,
} from "./server-functions";
import { appTree, declarationOf, type Found, SourceTree } from "./source-tree";

/**
 * **One body, two doors** (design 374 §B2; the owner's ruling on #1910):
 * what an operation of the app's API mirrors, it reaches through the same
 * function the web does, so the two cannot answer differently.
 *
 * - Each function an operation mirrors is its gate and **one call** to a
 *   name its file imports from its module's `ops/` door. The plumbing
 *   around that call (the D1 handle, the validator, a route's 401 and
 *   404) is allowed; anything more is logic the app would not share.
 * - The mirroring row's `run`, followed through the API module's own
 *   declarations, calls **that same name**.
 * - A mirror whose functions cannot share a body (the session's, which
 *   read the request's cookies) says why in `answersApart`, and that list
 *   only shrinks: its count is pinned, and one whose functions now pass
 *   fails as stale.
 *
 * Read from the parsed source, as the parity gate reads it: a
 * `functions.ts` or a route cannot be imported by a test. A call is told by
 * the module it comes from as well as its name, so a file's own function of
 * the same name is not the shared one.
 */

/**
How many mirrors answer apart. Lower it as they come to share a body.
*/
const ANSWERS_APART_PIN = 1;

/**
 * What a mirrored function may call besides its one shared call: its
 * gate, the D1 handle, the clock, the server function's own builder and validator,
 * and a route's request: its header, its address (`URL`), and its
 * `Response`.
 */
const PLUMBING = new Set([
  "createServerFn",
  "validator",
  "handler",
  "parse",
  "db",
  "coreDb",
  "primaryCoreDb",
  "nowSeconds",
  "optionalUserId",
  "requireUserId",
  "verifiedUserId",
  "requireUserIdBeforeTerms",
  "requireUserIdWhileLeaving",
  "sessionFromRequest",
  "get",
  "URL",
  "Response",
]);

interface Sharing {
  /**
  The source each function, row and declaration is read from.
  */
  readonly tree: SourceTree;
  readonly mirrors: Readonly<Record<string, Mirror>>;
}

/**
One call to a function of an `ops/` door.
*/
interface Shared {
  readonly name: string;
  readonly from: string;
}

/**
 * Whether a call builds the input schema its validator parses with
 * (`placeInput().parse(`): the validator, not a call beside the gate.
 */
function isInputBuilt({ name, node }: Call): boolean {
  return (
    name.endsWith("Input") &&
    ts.isCallExpression(node) &&
    node.arguments.length === 0 &&
    ts.isPropertyAccessExpression(node.parent) &&
    node.parent.name.text === "parse" &&
    ts.isCallExpression(node.parent.parent)
  );
}

function sharedOf({ name, from }: Call): Shared | undefined {
  return from?.endsWith("/ops") === true ? { name, from } : undefined;
}

/**
Whether a call is the plumbing round the shared one, and no import that only
goes by the same name.
*/
function isPlumbing(call: Call): boolean {
  return (
    isInputBuilt(call) ||
    (PLUMBING.has(call.name) && sharedOf(call) === undefined)
  );
}

/**
 * The one `ops/` function `door` calls, or what is wrong with it: a call to
 * neither the plumbing nor an `ops/` door, or not exactly one shared call.
 */
function sharedCallOf(door: Door): Shared | { failure: string } {
  const calls = door.calls.filter((call) => !isPlumbing(call));
  const extra = calls.filter((call) => sharedOf(call) === undefined);
  if (extra.length > 0) {
    const names = extra.map(({ name }) => name).join(", ");
    return { failure: `${door.name} calls ${names} beside its gate` };
  }
  const [only, ...more] = calls.map((call) => sharedOf(call));
  return only === undefined || more.length > 0
    ? { failure: `${door.name} makes ${String(calls.length)} shared calls` }
    : only;
}

const API = "src/modules/api/";

/**
 * Whether the code at `found`, followed through the API module's own
 * declarations it names, calls `shared`. Each declaration is read once.
 */
function doesReach(
  tree: SourceTree,
  { file, node }: Found,
  shared: Shared,
  seen = new Set<ts.Node>(),
): boolean {
  if (seen.has(node)) return false;
  seen.add(node);
  const { calls } = readCode(file, node);
  const isCalled = calls.some(
    ({ name, from }) => name === shared.name && from === shared.from,
  );
  if (isCalled) return true;
  const written = new Set(namesWrittenIn(node));
  return [...written]
    .map((name) => declarationOf(tree, file, name))
    .filter((found) => found !== undefined)
    .filter((found) => found.file.fileName.startsWith(API))
    .some((found) => doesReach(tree, found, shared, seen));
}

/**
Each name in `code`, as the file it is in writes it.
*/
function namesWrittenIn(code: ts.Node): string[] {
  const names: string[] = ts.isIdentifier(code) ? [code.text] : [];
  ts.forEachChild(code, (child) => {
    names.push(...namesWrittenIn(child));
  });
  return names;
}

function doorsIn(tree: SourceTree): ReadonlyMap<string, Door> {
  return new Map(
    [...serverFunctionsIn(tree), ...routeHandlersIn(tree)].map((door) => [
      door.name,
      door,
    ]),
  );
}

/**
What is wrong with one mirror that says it shares a body.
*/
function mirrorFailure(
  id: string,
  fnName: string,
  { tree, doors, rows }: Read,
): string | undefined {
  const door = doors.get(fnName);
  if (door === undefined) return `${id} mirrors ${fnName}, which is not read`;
  const shared = sharedCallOf(door);
  if ("failure" in shared) return shared.failure;
  const row = rows.get(id);
  return row !== undefined && doesReach(tree, row, shared)
    ? undefined
    : `${id} never calls ${shared.name}, which ${fnName} calls`;
}

interface Read {
  readonly tree: SourceTree;
  readonly doors: ReadonlyMap<string, Door>;
  readonly rows: ReadonlyMap<string, Found>;
}

function mirrorFailures(
  id: string,
  mirrored: readonly string[],
  read: Read,
): string[] {
  return mirrored
    .map((fnName) => mirrorFailure(id, fnName, read))
    .filter((failure) => failure !== undefined);
}

/**
What is wrong with one mirror that answers apart: nothing, unless it no longer has to.
*/
function apartFailures(
  id: string,
  mirrored: readonly string[],
  { doors }: Read,
): string[] {
  const isShare = mirrored.every((fnName) => {
    const door = doors.get(fnName);
    return door !== undefined && !("failure" in sharedCallOf(door));
  });
  return isShare ? [`${id} answers apart, but its functions share a body`] : [];
}

function sharingFailures({ tree, mirrors }: Sharing): string[] {
  const read = { tree, doors: doorsIn(tree), rows: operationRowsIn(tree) };
  return Object.entries(mirrors).flatMap(([id, mirror]) => {
    if (!("mirrors" in mirror)) return [];
    return mirror.answersApart === undefined
      ? mirrorFailures(id, mirror.mirrors, read)
      : apartFailures(id, mirror.mirrors, read);
  });
}

describe("one body, two doors", () => {
  it("holds every mirrored function to its gate and one shared call, and every mirroring row to that call", () => {
    // Each mirror names a function to find, so an empty scan fails.
    const mirrored = Object.values(OPERATION_MIRRORS).filter(
      (mirror) => "mirrors" in mirror,
    );
    expect(mirrored.length).toBeGreaterThan(10);
    expect(
      sharingFailures({ tree: appTree(), mirrors: OPERATION_MIRRORS }),
    ).toStrictEqual([]);
  });

  it("pins how many mirrors answer apart", () => {
    const apart = Object.values(OPERATION_MIRRORS).filter(
      (mirror) => "mirrors" in mirror && mirror.answersApart !== undefined,
    );
    expect(apart).toHaveLength(ANSWERS_APART_PIN);
  });
});

describe("one body, two doors, over fixtures", () => {
  const FUNCTIONS = `
import { createServerFn } from "@tanstack/react-start";
import { requireUserId } from "../auth";
import { listThings, thingPhoto } from "./ops";
import * as ops from "./ops";
import { listThings as listOwn } from "./ops";
import { listThings as parse, audit } from "./service";
export const listFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => input.parse(data))
  .handler(async ({ data }) => {
    const userId = await requireUserId();
    return listThings(db(), userId, data);
  });
export const apartFn = createServerFn({ method: "GET" }).handler(async () => readCookies(request()));
`;
  const ROUTE = `
import { thingPhoto } from "../../modules/things/ops";
export const Route = createFileRoute("/things/photo")({ server: { handlers: {
  GET: async ({ request, params }) => {
    const session = await sessionFromRequest(request);
    if (!session) return new Response("Unauthorized", { status: 401 });
    const served = await thingPhoto(coreDb(), session.user.id, request.headers.get("x"));
    return served ?? new Response("Not found", { status: 404 });
  },
} } });
`;
  const ROWS = `
import { listRun, photoRun } from "./runs";
export function operationRows() {
  return [
    sessionOperation({ id: "list", gate: "requireUserId", run: listRun }),
    sessionOperation({ id: "photo", run: async (input) => (await photoRun(input)) ?? NOT_FOUND }),
    sessionOperation({ id: "apart", run: apartRun }),
  ];
}
`;
  const RUNS = `
import { listThings, thingPhoto } from "../things/ops";
export async function listRun() { return mapped(await listThings(coreDb())); }
export async function photoRun() { return new Served(await thingPhoto()); }
function mapped(x) { return x; }
`;
  const CALL = "listThings(db(), userId, data)";

  const MIRRORS: Sharing["mirrors"] = {
    list: { mirrors: ["things/functions.ts listFn"] },
    photo: { mirrors: ["routes/things/photo.ts GET"] },
    apart: {
      mirrors: ["things/functions.ts apartFn"],
      answersApart: "it reads the request's cookies",
    },
  };

  interface Changed {
    readonly functions?: string;
    readonly route?: string;
    readonly runs?: string;
    readonly mirrors?: Sharing["mirrors"];
  }

  function failuresOf({
    functions = FUNCTIONS,
    route = ROUTE,
    runs = RUNS,
    mirrors = MIRRORS,
  }: Changed = {}): string[] {
    return sharingFailures({
      tree: new SourceTree({
        "src/modules/things/functions.ts": functions,
        "src/routes/things/photo.ts": route,
        "src/modules/api/operation-rows.ts": ROWS,
        "src/modules/api/runs.ts": runs,
      }),
      mirrors,
    });
  }

  const validating = (validated: string) => ({
    functions: FUNCTIONS.replace("input.parse(data)", () => validated),
  });

  /**
  The fixture with `code` where `listFn` makes its shared call.
  */
  const calling = (code: string) => ({
    functions: FUNCTIONS.replace(CALL, () => code),
  });

  it("passes a function that is its gate and one shared call, mirrored by a row that reaches it", () => {
    expect(failuresOf()).toStrictEqual([]);
  });

  it.each([
    ["off the whole door", `ops.${CALL}`],
    ["under another name", "listOwn(db(), userId, data)"],
  ])("passes the shared call made %s", (_, code) => {
    expect(failuresOf(calling(code))).toStrictEqual([]);
  });

  it.each([
    ["beside it", `(audit(userId), ${CALL})`, "audit"],
    ["in a template's hole", `(\`\${audit(userId)}\`, ${CALL})`, "audit"],
    ["as a template's tag", `(audit\`x\`, ${CALL})`, "audit"],
    ["by a string", `(service["audit"](userId), ${CALL})`, "audit"],
    ["with no name", `((() => 1)(), ${CALL})`, "(unnamed)"],
    ["by an import named as the plumbing", `(parse(1), ${CALL})`, "listThings"],
  ])("fails a mirrored function with logic %s", (_, code, name) => {
    expect(failuresOf(calling(code))).toStrictEqual([
      `things/functions.ts listFn calls ${name} beside its gate`,
    ]);
  });

  it("reads an input schema built on call as the validator, and no other call", () => {
    expect(failuresOf(validating("listInput().parse(data)"))).toStrictEqual([]);
    expect(
      failuresOf(validating("listInput().parse(tidied(data))")),
    ).toStrictEqual([
      "things/functions.ts listFn calls tidied beside its gate",
    ]);
    expect(failuresOf(validating("listInput(1).parse(data)"))).toStrictEqual([
      "things/functions.ts listFn calls listInput beside its gate",
    ]);
    expect(failuresOf(validating("other().parse(data)"))).toStrictEqual([
      "things/functions.ts listFn calls other beside its gate",
    ]);
  });

  it("fails a mirrored function that calls no shared function, or two", () => {
    expect(
      failuresOf({ route: ROUTE.replace("things/ops", "things/photos") }),
    ).toStrictEqual([
      "routes/things/photo.ts GET calls thingPhoto beside its gate",
    ]);
    expect(failuresOf(calling("undefined"))).toStrictEqual([
      "things/functions.ts listFn makes 0 shared calls",
    ]);
    expect(failuresOf(calling(`(await ${CALL}, ${CALL})`))).toStrictEqual([
      "things/functions.ts listFn makes 2 shared calls",
    ]);
  });

  it.each([
    ["never", "mapped(await other())"],
    ["only in a string", 'mapped("listThings(db)")'],
    ["only by name, from elsewhere", "mapped(await own.listThings(coreDb()))"],
  ])("fails a row that reaches the shared call %s", (_, code) => {
    expect(
      failuresOf({
        runs: RUNS.replace("mapped(await listThings(coreDb()))", () => code),
      }),
    ).toStrictEqual([
      "list never calls listThings, which things/functions.ts listFn calls",
    ]);
  });

  it("fails a mirror that names a function it cannot read", () => {
    expect(
      failuresOf({
        mirrors: { list: { mirrors: ["things/functions.ts goneFn"] } },
      }),
    ).toStrictEqual([
      "list mirrors things/functions.ts goneFn, which is not read",
    ]);
  });

  it("fails a mirror whose operation has no row", () => {
    expect(
      failuresOf({
        mirrors: { gone: { mirrors: ["things/functions.ts listFn"] } },
      }),
    ).toStrictEqual([
      "gone never calls listThings, which things/functions.ts listFn calls",
    ]);
  });

  it("fails a stale answersApart, whose functions now share a body", () => {
    expect(
      failuresOf({
        mirrors: {
          list: {
            mirrors: ["things/functions.ts listFn"],
            answersApart: "it once read cookies",
          },
        },
      }),
    ).toStrictEqual(["list answers apart, but its functions share a body"]);
  });
});
