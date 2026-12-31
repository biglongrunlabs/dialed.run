import { describe, expect, it } from "vitest";

import {
  IS_PARITY_COMPLETE,
  OPERATION_MIRRORS,
  PLACES,
  type Mirror,
  type Place,
} from "./api-parity-lists";
import { operationRowsIn, sessionGatesIn } from "./operation-source";
import {
  type Code,
  classOf,
  doesAsk,
  readCode,
  routeHandlersIn,
  serverFunctionsIn,
} from "./server-functions";
import { appTree, SourceTree } from "./source-tree";

/**
 * **The parity gate** (design 370, #1797): the app gets what the web has,
 * or it is left out on purpose.
 *
 * **Default-deny.** Every server function has exactly one place in
 * `./api-parity-lists.ts`: an operation of the app's API mirrors it, or
 * it has a row in `PLACES` saying it is pending (an app operation not
 * built yet) or excluded (the Desk's, the web's alone, or replaced). A new
 * server function fails until someone decides which, and that is a
 * product call. The rules:
 *
 * - a function with no place fails, and so does one with a row that an
 *   operation also mirrors;
 * - a row, or a mirror, that names no server function fails;
 * - a `desk` row fails on a function the Desk's gate does not guard, so
 *   "it's the Desk's" cannot be said of a runner's function;
 * - every operation says what it mirrors, or why it mirrors nothing;
 * - **the class-match rule** (design 374 §B1): an operation's gate is at
 *   least as strong as the gate of every function it mirrors, so the app
 *   never reaches with less what the web guards with more; and no
 *   operation mirrors the Desk's;
 * - the `pending` rows only shrink: one an operation mirrors fails by
 *   the first rule, their count is pinned below, and once
 *   `IS_PARITY_COMPLETE` is set there are none.
 *
 * Until session operations can be written (#765), a new runner-facing
 * function has nowhere to go but `pending`: add its row and raise the pin
 * by one, which the owner's label on this file approves. After that the
 * pin is never raised.
 *
 * Read from the parsed source, as `verification-class` reads it: a
 * `functions.ts` or a route cannot be imported by a test, and the
 * operations need the Worker's bindings. `api-parity.test.ts` asks the
 * running table that it is the one read here. Route handlers are placed as
 * server functions are, by `verification-class`'s names
 * (`routes/closet/photo.$itemId.$size.ts GET`).
 */

/**
How many rows are `pending`. Lower it as operations land.
*/
const PENDING_PIN = 84;

interface ServerFunction extends Code {
  readonly name: string;
}

interface Parity {
  readonly functions: readonly ServerFunction[];
  readonly operationIds: readonly string[];
  readonly places: Readonly<Record<string, Place>>;
  readonly pendingPin: number;
  readonly isComplete: boolean;
  readonly mirrors: Readonly<Record<string, Mirror>>;
  /**
  Each session row's gate, by its id; a row with none here asks no session.
  */
  readonly gates: Readonly<Record<string, string>>;
}

/**
 * Whether the Desk's gate guards this code: `requireAdmin`, or the gate
 * the Desk's door asks (`optionalVerifiedUserId`), as `classOf` reads it.
 */
function isDeskGated(code: Code): boolean {
  return ["admin", "admin-unconfirmed", "verified-viewer"].includes(
    classOf(code),
  );
}

/**
 * How much a gate asks, weakest first: nothing; any session a purge has
 * not reached; a session behind on the terms; a runner on the terms; a
 * confirmed address too. `strengthOf` reads a body's from its code, and a
 * session row's from the gate it names.
 */
const GATE_ORDER = [
  "none",
  "requireUserIdWhileLeaving",
  "requireUserIdBeforeTerms",
  "requireUserId",
  "verifiedUserId",
] as const;

type Strength = (typeof GATE_ORDER)[number];

/**
 * The strongest gate a body asks, read from its code: `verifiedUserId`;
 * `requireUserId`; a gate that holds a runner behind on the terms
 * (`requireUserIdBeforeTerms`, and the two that ask it inside,
 * `requireSignedInSince` and `checkCurrentPassword`); then any session at
 * all (`requireUserIdWhileLeaving`, or a route handler's
 * `sessionFromRequest` that is not only optional).
 */
function strengthOf(code: Code): Strength {
  if (doesAsk(code, "verifiedUserId")) return "verifiedUserId";
  if (doesAsk(code, "requireUserId")) return "requireUserId";
  const isBeforeTerms = [
    "requireUserIdBeforeTerms",
    "requireSignedInSince",
    "checkCurrentPassword",
  ].some((gate) => doesAsk(code, gate));
  if (isBeforeTerms) return "requireUserIdBeforeTerms";
  return classOf(code) === "unconfirmed" ? "requireUserIdWhileLeaving" : "none";
}

function mirroredBy(mirror: Mirror): readonly string[] {
  return "mirrors" in mirror ? mirror.mirrors : [];
}

/**
Each row and each mirror that names no server function, as a failure.
*/
function staleEntries(parity: Parity, names: ReadonlySet<string>): string[] {
  const listed = [
    ...Object.keys(parity.places).map((name) => ["PLACES", name] as const),
    ...Object.entries(parity.mirrors).flatMap(([id, mirror]) =>
      mirroredBy(mirror).map(
        (name) => [`OPERATION_MIRRORS.${id}`, name] as const,
      ),
    ),
  ];
  return listed
    .filter(([, name]) => !names.has(name))
    .map(([list, name]) => `${list} names ${name}, which no module has`);
}

/**
The operations and `OPERATION_MIRRORS`, held to each other.
*/
function operationFailures(parity: Parity): string[] {
  const ids = new Set(parity.operationIds);
  return [
    ...parity.operationIds
      .filter((id) => !Object.hasOwn(parity.mirrors, id))
      .map((id) => `operation ${id} has no row in OPERATION_MIRRORS`),
    ...Object.keys(parity.mirrors)
      .filter((id) => !ids.has(id))
      .map((id) => `OPERATION_MIRRORS names ${id}, which is no operation`),
  ];
}

/**
 * The class-match rule: each mirroring operation's gate against each
 * function it mirrors. A Desk function is mirrored by none.
 */
function gateFailures(
  parity: Parity,
  bodies: ReadonlyMap<string, Code>,
): string[] {
  return Object.entries(parity.mirrors).flatMap(([id, mirror]) => {
    const gate = parity.gates[id] ?? "none";
    return mirroredBy(mirror)
      .map((name) => gateFailure(id, gate, name, bodies.get(name)))
      .filter((failure) => failure !== undefined);
  });
}

/**
One mirrored function against its operation's gate: a failure, or none.
*/
function gateFailure(
  id: string,
  gate: string,
  name: string,
  body: Code | undefined,
): string | undefined {
  if (body === undefined) return undefined;
  if (isDeskGated(body)) return `${id} mirrors ${name}, the Desk's`;
  const asked = strengthOf(body);
  // A gate that is none of these, `unread` among them, is less than each.
  const order: readonly string[] = GATE_ORDER;
  return order.indexOf(gate) < order.indexOf(asked)
    ? `${id} asks ${gate}, less than ${name}'s ${asked}`
    : undefined;
}

/**
The `pending` rows against their pin and the marker.
*/
function pendingFailures(parity: Parity): string[] {
  const count = Object.values(parity.places).filter(
    (place) => place === "pending",
  ).length;
  const failures: string[] = [];
  if (count !== parity.pendingPin) {
    failures.push(
      `${String(count)} rows are pending, pinned at ${String(parity.pendingPin)}`,
    );
  }
  if (parity.isComplete && count > 0) {
    failures.push(
      `IS_PARITY_COMPLETE is set with ${String(count)} still pending`,
    );
  }
  return failures;
}

/**
One function's failures: no place, two places, or a Desk row it cannot have.
*/
function placeFailures(
  found: ServerFunction,
  parity: Parity,
  mirrored: ReadonlySet<string>,
): string[] {
  const { name } = found;
  const place = Object.hasOwn(parity.places, name)
    ? parity.places[name]
    : undefined;
  if (place === undefined) {
    return mirrored.has(name) ? [] : [`${name}: no operation and no row`];
  }
  const failures: string[] = [];
  if (mirrored.has(name)) {
    failures.push(`${name}: an operation mirrors it, and it still has a row`);
  }
  if (place === "desk" && !isDeskGated(found)) {
    failures.push(`${name}: placed as the Desk's, without its gate`);
  }
  return failures;
}

/**
Every way the table and the tree disagree; none when they agree.
*/
function parityFailures(parity: Parity): string[] {
  const mirrored = new Set(
    Object.values(parity.mirrors).flatMap((mirror) => mirroredBy(mirror)),
  );
  return [
    ...parity.functions.flatMap((found) =>
      placeFailures(found, parity, mirrored),
    ),
    ...staleEntries(parity, new Set(parity.functions.map(({ name }) => name))),
    ...operationFailures(parity),
    ...gateFailures(
      parity,
      new Map(parity.functions.map((found) => [found.name, found])),
    ),
    ...pendingFailures(parity),
  ];
}

describe("every server function has a place against the app's API (#1797)", () => {
  const app = appTree();
  const handlers = routeHandlersIn(app);
  const functions = [...serverFunctionsIn(app), ...handlers];
  const operationIds = Array.from(operationRowsIn(app), ([id]) => id);
  const gates = sessionGatesIn(app);

  it("finds the functions, the route handlers and operations it checks", () => {
    expect(functions.length).toBeGreaterThan(100);
    expect(handlers.length).toBeGreaterThan(10);
    expect(operationIds.length).toBeGreaterThan(0);
    expect(Object.keys(gates).length).toBeGreaterThan(0);
  });

  it("reads every session row's gate, its own or a helper's", () => {
    expect(new Set(Object.values(gates))).not.toContain("unread");
  });

  it("finds the tree and the table in agreement", () => {
    expect(
      parityFailures({
        functions,
        operationIds,
        places: PLACES,
        pendingPin: PENDING_PIN,
        isComplete: IS_PARITY_COMPLETE,
        mirrors: OPERATION_MIRRORS,
        gates,
      }),
    ).toStrictEqual([]);
  });
});

/**
 * The gate, tested: a small tree where every rule can be broken one at a
 * time. `listFn` is a runner's, mirrored by `list`; `draftFn` is pending;
 * `deskFn` and `doorFn` are the Desk's; `landingFn` is the web's alone;
 * the photo route's GET is a runner's too, mirrored by `photo`.
 */
describe("the parity rules, over a fixture", () => {
  const SOURCE = `
export const listFn = createServerFn({ method: "GET" }).handler(async () =>
  listItems(await requireUserId()),
);
export const draftFn = createServerFn({ method: "GET" }).handler(async () =>
  listDrafts(await requireUserId()),
);
export const deskFn = createServerFn({ method: "GET" }).handler(async () => {
  requireAdmin(await verifiedUserId());
});
export const doorFn = createServerFn({ method: "GET" }).handler(async () =>
  isOperator(await optionalVerifiedUserId()),
);
export const landingFn = createServerFn({ method: "GET" }).handler(async () =>
  readLanding(),
);
`;
  const ROUTE = `
export const Route = createFileRoute("/closet/photo/$itemId")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await sessionFromRequest(request);
        return photoOf(session);
      },
    },
  },
});
`;
  const LIST = "closet/functions.ts listFn";
  const PHOTO = "routes/closet/photo.$itemId.ts GET";
  const DRAFT = "closet/functions.ts draftFn";
  const DESK = "closet/functions.ts deskFn";
  const DOOR = "closet/functions.ts doorFn";
  const LANDING = "closet/functions.ts landingFn";
  const GONE = "closet/functions.ts goneFn";

  const tree = new SourceTree({
    "src/modules/closet/functions.ts": SOURCE,
    "src/routes/closet/photo.$itemId.ts": ROUTE,
  });

  const agreed: Parity = {
    functions: [...serverFunctionsIn(tree), ...routeHandlersIn(tree)],
    operationIds: ["list", "meta", "photo"],
    places: {
      [DRAFT]: "pending",
      [DESK]: "desk",
      [DOOR]: "desk",
      [LANDING]: { webOnly: "an email link's landing" },
    },
    pendingPin: 1,
    isComplete: false,
    mirrors: {
      list: { mirrors: [LIST] },
      meta: { mirrorsNone: "the API's own version" },
      photo: { mirrors: [PHOTO] },
    },
    gates: { list: "requireUserId", photo: "requireUserIdWhileLeaving" },
  };

  /**
  The fixture with `rows` over its table.
  */
  function withPlaces(rows: Readonly<Record<string, Place>>): Parity {
    return { ...agreed, places: { ...agreed.places, ...rows } };
  }

  it("reads the fixture's five functions and its route, and passes it as it stands", () => {
    expect(agreed.functions.map(({ name }) => name)).toStrictEqual([
      LIST,
      DRAFT,
      DESK,
      DOOR,
      LANDING,
      PHOTO,
    ]);
    expect(parityFailures(agreed)).toStrictEqual([]);
  });

  it("refuses a function nobody has placed", () => {
    expect(
      parityFailures({
        ...agreed,
        places: { [DESK]: "desk", [DOOR]: "desk", [DRAFT]: "pending" },
      }),
    ).toStrictEqual([`${LANDING}: no operation and no row`]);
  });

  it.each<[string, Place]>([
    ["pending", "pending"],
    ["excluded", { replaced: "something else" }],
  ])("refuses a mirrored function that is also %s", (_, place) => {
    expect(
      parityFailures({ ...withPlaces({ [LIST]: place }), pendingPin: 2 }),
    ).toContain(`${LIST}: an operation mirrors it, and it still has a row`);
  });

  it("reports a mirrored function's row and nothing else", () => {
    expect(
      parityFailures(withPlaces({ [LIST]: { webOnly: "why" } })),
    ).toStrictEqual([
      `${LIST}: an operation mirrors it, and it still has a row`,
    ]);
  });

  it("lets two operations mirror one function", () => {
    expect(
      parityFailures({
        ...agreed,
        operationIds: [...agreed.operationIds, "listAgain"],
        mirrors: { ...agreed.mirrors, listAgain: { mirrors: [LIST] } },
        gates: { ...agreed.gates, listAgain: "requireUserId" },
      }),
    ).toStrictEqual([]);
  });

  it("refuses a row that names no function", () => {
    expect(parityFailures(withPlaces({ [GONE]: "desk" }))).toStrictEqual([
      `PLACES names ${GONE}, which no module has`,
    ]);
  });

  it("refuses a mirror that names no function", () => {
    expect(
      parityFailures({
        ...agreed,
        mirrors: { ...agreed.mirrors, list: { mirrors: [LIST, GONE] } },
      }),
    ).toStrictEqual([
      `OPERATION_MIRRORS.list names ${GONE}, which no module has`,
    ]);
  });

  it("refuses a Desk row on a function the Desk's gate does not guard", () => {
    expect(parityFailures(withPlaces({ [LANDING]: "desk" }))).toStrictEqual([
      `${LANDING}: placed as the Desk's, without its gate`,
    ]);
  });

  it("refuses an operation with no row, and a row with no operation", () => {
    expect(
      parityFailures({
        ...agreed,
        operationIds: [...agreed.operationIds, "pieces"],
      }),
    ).toStrictEqual(["operation pieces has no row in OPERATION_MIRRORS"]);
    expect(
      parityFailures({ ...agreed, operationIds: ["list", "photo"] }),
    ).toStrictEqual(["OPERATION_MIRRORS names meta, which is no operation"]);
  });

  it("refuses a route handler nobody has placed, as it does a function", () => {
    expect(
      parityFailures({
        ...agreed,
        operationIds: ["list", "meta"],
        mirrors: {
          list: { mirrors: [LIST] },
          meta: { mirrorsNone: "the API's own version" },
        },
      }),
    ).toStrictEqual([`${PHOTO}: no operation and no row`]);
  });

  it.each<[string, string | undefined, string]>([
    ["what its row doesn't say", "unread", "unread"],
    ["no session at all", undefined, "none"],
    [
      "a leaving runner's",
      "requireUserIdWhileLeaving",
      "requireUserIdWhileLeaving",
    ],
    [
      "one behind on the terms",
      "requireUserIdBeforeTerms",
      "requireUserIdBeforeTerms",
    ],
  ])(
    "refuses an operation that asks %s of a function that asks requireUserId",
    (_, gate, named) => {
      const gates: Parity["gates"] =
        gate === undefined
          ? { photo: "requireUserIdWhileLeaving" }
          : { ...agreed.gates, list: gate };
      expect(parityFailures({ ...agreed, gates })).toStrictEqual([
        `list asks ${named}, less than ${LIST}'s requireUserId`,
      ]);
    },
  );

  it.each([
    ["requireAdmin(await verifiedUserId())", "the Desk's"],
    ["await verifiedUserId()", "verifiedUserId"],
    ["await requireUserId()", "requireUserId"],
    ["await requireUserIdBeforeTerms()", "requireUserIdBeforeTerms"],
    ["await requireSignedInSince()", "requireUserIdBeforeTerms"],
    ["await checkCurrentPassword(data)", "requireUserIdBeforeTerms"],
    ["await requireUserIdWhileLeaving()", "requireUserIdWhileLeaving"],
    ["await sessionFromRequest(request)", "requireUserIdWhileLeaving"],
    ["optionalUserIdFrom(await sessionFromRequest(request))", undefined],
    ["await optionalUserId()", undefined],
  ])("reads what %s asks of a session", (call, asked) => {
    const name = "closet/functions.ts readFn";
    const failures = parityFailures({
      ...agreed,
      functions: [{ name, ...codeOf(`handler(async () => read(${call}))`) }],
      places: {},
      pendingPin: 0,
      operationIds: ["read"],
      mirrors: { read: { mirrors: [name] } },
      gates: {},
    });
    expect(failures).toStrictEqual(
      asked === undefined
        ? []
        : [
            asked === "the Desk's"
              ? `read mirrors ${name}, the Desk's`
              : `read asks none, less than ${name}'s ${asked}`,
          ],
    );
  });

  it("lets an operation ask more than the function it mirrors", () => {
    expect(
      parityFailures({
        ...agreed,
        gates: { list: "verifiedUserId", photo: "requireUserId" },
      }),
    ).toStrictEqual([]);
  });

  it("refuses an operation with no session that mirrors a route's session read", () => {
    expect(
      parityFailures({ ...agreed, gates: { list: "requireUserId" } }),
    ).toStrictEqual([
      `photo asks none, less than ${PHOTO}'s requireUserIdWhileLeaving`,
    ]);
  });

  it("refuses an operation that mirrors the Desk's, whatever it asks", () => {
    expect(
      parityFailures({
        ...agreed,
        places: {
          [DRAFT]: "pending",
          [DOOR]: "desk",
          [LANDING]: { webOnly: "x" },
        },
        mirrors: { ...agreed.mirrors, list: { mirrors: [LIST, DESK] } },
        gates: { ...agreed.gates, list: "verifiedUserId" },
      }),
    ).toStrictEqual([`list mirrors ${DESK}, the Desk's`]);
  });

  it.each([
    [0, "1 rows are pending, pinned at 0"],
    [2, "1 rows are pending, pinned at 2"],
  ])("refuses a pending count that is not its pin (%i)", (pin, failure) => {
    expect(parityFailures({ ...agreed, pendingPin: pin })).toStrictEqual([
      failure,
    ]);
  });

  it("refuses anything pending once parity is complete, and nothing when no row is", () => {
    expect(parityFailures({ ...agreed, isComplete: true })).toStrictEqual([
      "IS_PARITY_COMPLETE is set with 1 still pending",
    ]);
    expect(
      parityFailures({
        ...agreed,
        isComplete: true,
        places: { [DESK]: "desk", [DOOR]: "desk", [LANDING]: { webOnly: "x" } },
        pendingPin: 0,
        mirrors: { ...agreed.mirrors, list: { mirrors: [LIST, DRAFT] } },
      }),
    ).toStrictEqual([]);
  });
});

/**
What a line of code names and calls.
*/
function codeOf(source: string): Code {
  const file = new SourceTree({ "src/probe.ts": source }).file("src/probe.ts");
  if (file === undefined) throw new Error("no code");
  return readCode(file, file);
}

describe("an operation's row, read from its source", () => {
  const ROWS = `
import {
  agreed, either, noInput, ownRead, round, sometimes, strong, weak,
} from "./operations";
export function operationRows() {
  return [
    openOperation({ id: "meta", run: metaRun }),
    sessionOperation({ id: "own", gate: "requireUserId", run: ownRun }),
    sessionOperation({ id: "read", ...ownRead(), run: readRun }),
    sessionOperation({ id: "leaving", ...leaving, run: leavingRun }),
    sessionOperation({ id: "last", ...strong(), ...weak() }),
    sessionOperation({ id: "either", ...either() }),
    sessionOperation({ id: "held", ...strong(), gate: heldInAVariable }),
    sessionOperation({ id: "short", ...strong(), gate }),
    sessionOperation({ id: "sometimes", ...sometimes() }),
    sessionOperation({ id: "beside", ...strong(), ...unknown }),
    sessionOperation({ id: "round", ...round() }),
    sessionOperation({ id: "agreed", ...agreed(), ...noInput() }),
    // sessionOperation({ id: "gone", gate: "requireUserId" }),
  ];
}
`;
  const HELPERS = `
export function signedInRead(params) {
  return { method: "GET", gate: "requireUserIdBeforeTerms", params } as const;
}
export function ownRead() { return signedInRead({}); }
export function noInput() { return { params: {} }; }
export function strong() { return { gate: "verifiedUserId" }; }
export function weak() { return { gate: "requireUserIdWhileLeaving" }; }
export function either(a) {
  if (a) return { gate: "verifiedUserId" };
  return { gate: "requireUserIdWhileLeaving" };
}
export function sometimes(a) {
  if (a) return { gate: "verifiedUserId" };
  return {};
}
export function agreed(a) {
  if (a) return strong();
  return { gate: "verifiedUserId" };
}
export function round() { return round(); }
`;
  const rows = new SourceTree({
    "src/modules/api/operation-rows.ts": ROWS,
    "src/modules/api/operations.ts": HELPERS,
  });

  it("is found by its id", () => {
    expect(Array.from(operationRowsIn(rows), ([id]) => id)).toStrictEqual([
      "meta",
      "own",
      "read",
      "leaving",
      "last",
      "either",
      "held",
      "short",
      "sometimes",
      "beside",
      "round",
      "agreed",
    ]);
  });

  it("names its gate, itself or through a helper, or is unread", () => {
    expect(sessionGatesIn(rows)).toStrictEqual({
      own: "requireUserId",
      read: "requireUserIdBeforeTerms",
      leaving: "unread",
      // More than one place gives it, or a helper's answers differ.
      last: "unread",
      either: "unread",
      held: "unread",
      short: "unread",
      sometimes: "unread",
      beside: "unread",
      round: "unread",
      agreed: "verifiedUserId",
    });
  });
});
