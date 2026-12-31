import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { areWritten, isWritten, wronglyTaken } from "./as-written";
import { nameOfMember, readCode } from "./server-functions";
import { appTree, declaredBy, SourceTree, unwrapped } from "./source-tree";

/**
 * The firings' jobs from other modules are the dispatch's own imports
 * (design 253): account deletion's purge (task 126, ACC-9), the data
 * export's sweep (ACC-10), the handle re-ask (task 126 PR B), the product
 * link a confirmation owes (design 133), the auth rows' and the answered
 * access requests' sweeps, and the copyright holds' (D-130). The dead
 * invite claims' sweep is called straight from the daily firing.
 * `handleScheduled` spreads what a test hands it over them, so every test
 * of a firing can replace one. What no test of a firing can see is the
 * wiring of the real ones, so it is read from the source here. Without it,
 * a job dropped from `liveUpkeep` never runs, and every test that hands in
 * a fake still passes.
 *
 * `src/server.ts` cannot be imported by a test (it pulls TanStack Start's
 * server entry), so it is read the same way: it hands in only the two speed
 * checks, which read the route names this tree could have written.
 */
const SCHEDULED = "src/modules/dispatch/scheduled.ts";
const QUEUES = "src/modules/dispatch/queues.ts";
const SERVER = "src/server.ts";

/**
What each file's jobs are, by the module each is taken from.
*/
const TAKEN: Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
> = {
  [SCHEDULED]: {
    "src/modules/account/access": [
      "forgetAnsweredRequests",
      "forgetDeadClaims",
    ],
    "src/modules/account/export-build": [
      "checkTooLargeExports",
      "sweepExports",
    ],
    "src/modules/account/handles": ["rescreenHandlesFromEnv"],
    "src/modules/account/purge": ["livePurgeDeps", "purgeDueAccounts"],
    "src/modules/auth/expired-rows": [
      "sweepExpiredAuthRows",
      "sweepExpiredCounts",
      "sweepExpiredStates",
    ],
    "src/modules/closet": ["linkTypedGarments"],
    "src/modules/feed/moderation": ["sweepCopyrightHolds"],
    "src/modules/products": ["forgetMaker"],
  },
  [QUEUES]: {
    "src/modules/account/export-build": ["exportConsumersFromEnv"],
  },
  [SERVER]: {
    "@tanstack/react-router": ["createRouter"],
    "src/modules/dispatch": [
      "handleQueueBatch",
      "handleScheduled",
      "liveLinkOpensRollup",
    ],
    "src/modules/ops/speed": [
      "dailySpeed",
      "hourlySpeed",
      "hourlySpeedDepsFromEnv",
      "knownRoutes",
      "speedDigestDepsFromEnv",
    ],
    "src/routeTree.gen": ["routeTree"],
  },
};

/**
The jobs a firing runs itself, so no test can replace one.
*/
const CALLED = [
  "checkTooLargeExports",
  "forgetDeadClaims",
  "sweepExpiredCounts",
  "sweepExpiredStates",
];

const LIVE_UPKEEP = `{
  purgeAccounts: (anomalies) =>
    purgeDueAccounts(anomalies, livePurgeDeps({ forgetMaker })),
  sweepExports,
  rescreenHandles: rescreenHandlesFromEnv,
  linkProducts: linkTypedGarments,
  sweepAuthRows: sweepExpiredAuthRows,
  forgetAnsweredRequests,
  sweepCopyrightHolds,
}`;

/**
 * What the Worker entry hands a firing. The speed checks (design 165) are
 * `ops`'s own, handed in because they judge only the route names this tree
 * has (SA-M34), and because they read Cloudflare's Analytics Engine SQL API
 * with the account token. That second reason is the rule: a job that reads
 * the Cloudflare API with the account token is handed in here, so a test of
 * a firing never calls it; every other job is the dispatch's own (design
 * 253). The link opens' rollup (design 364) is handed in for that reason.
 */
const HANDED_IN = `await handleScheduled(controller, {
  upkeep: {
    rollupLinkOpens: liveLinkOpensRollup,
    speed: (today, anomalies) =>
      dailySpeed(today, anomalies, speedDigestDepsFromEnv(isKnownRoute)),
    speedHourly: (now, report) =>
      hourlySpeed(now, report, hourlySpeedDepsFromEnv(isKnownRoute)),
  },
});`;

/**
What a constant at the top of the file is given.
*/
function constantIn(file: ts.SourceFile, name: string): ts.Node | undefined {
  const found = file.statements
    .flatMap((statement) => declaredBy(statement))
    .find(([declared]) => declared === name)?.[1];
  return found !== undefined && ts.isVariableDeclaration(found)
    ? found.initializer
    : undefined;
}

function functionIn(
  file: ts.SourceFile,
  name: string,
): readonly ts.Statement[] {
  const found = file.statements.find(
    (statement) =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  return found !== undefined && ts.isFunctionDeclaration(found)
    ? (found.body?.statements ?? [])
    : [];
}

function wrongInScheduled(file: ts.SourceFile): string[] {
  const wrong: string[] = [];
  if (!isWritten(constantIn(file, "liveUpkeep"), LIVE_UPKEEP)) {
    wrong.push("liveUpkeep is not the jobs it should be");
  }
  const spreads = functionIn(file, "handleScheduled").filter((statement) =>
    areWritten(
      [statement],
      "const upkeep: Upkeep = { ...liveUpkeep, ...options?.upkeep };",
    ),
  );
  const { calls, names } = readCode(file, file);
  // Its declaration and the spread: read anywhere else, a test's own job
  // would not be the one that runs.
  const isReadOnce = names.filter((name) => name === "liveUpkeep").length === 2;
  if (!isReadOnce || spreads.length !== 1) {
    wrong.push(
      "a firing doesn't run liveUpkeep with what it is handed over it",
    );
  }
  for (const job of CALLED) {
    if (calls.every(({ name, from }) => name !== job || from === undefined)) {
      wrong.push(`${job} is never called`);
    }
  }
  return wrong;
}

/**
What a queue's batch is given to, by the queue's name.
*/
function consumerOf(
  file: ts.SourceFile,
  queue: string,
): readonly ts.Statement[] {
  const clauses = pickNodes(file, (node) =>
    ts.isCaseClause(node) &&
    ts.isStringLiteral(node.expression) &&
    node.expression.text === queue
      ? node
      : undefined,
  );
  // One case, in the function the Worker calls: another could be the right
  // one, and never run.
  const [clause, ...others] = clauses.filter(
    (one) =>
      ts.isSwitchStatement(one.parent.parent) &&
      functionIn(file, "handleQueueBatch").includes(one.parent.parent),
  );
  const [block] = clause?.statements ?? [];
  return block !== undefined && others.length === 0 && ts.isBlock(block)
    ? block.statements
    : [];
}

const CONSUMERS: ReadonlyMap<string, string> = new Map([
  ["dialed-exports", "batch"],
  ["dialed-exports-dlq", "deadLetters"],
]);

function wrongInQueues(file: ts.SourceFile): string[] {
  return [...CONSUMERS]
    .filter(
      ([queue, consumer]) =>
        !areWritten(
          consumerOf(file, queue),
          `await (exports ?? exportConsumersFromEnv()).${consumer}(batch); break;`,
        ),
    )
    .map(([queue, consumer]) => `${queue} is not given to ${consumer}`);
}

/**
What the Worker's own handler tries, by the handler's name.
*/
function triedBy(
  file: ts.SourceFile,
  handler: string,
): readonly ts.Statement[] {
  const entry = file.statements.find((one) => ts.isExportAssignment(one));
  if (entry === undefined || !ts.isExportAssignment(entry)) return [];
  const handlers = unwrapped(entry.expression);
  if (!ts.isObjectLiteralExpression(handlers)) return [];
  const found = handlers.properties.find(
    (one) => nameOfMember(one) === handler,
  );
  if (found === undefined || !ts.isMethodDeclaration(found)) return [];
  const [first] = found.body?.statements ?? [];
  return first !== undefined && ts.isTryStatement(first)
    ? first.tryBlock.statements
    : [];
}

function wrongInServer(file: ts.SourceFile): string[] {
  const wrong: string[] = [];
  if (!areWritten(triedBy(file, "queue"), "await handleQueueBatch(batch);")) {
    wrong.push("the queue handler does something else");
  }
  if (!areWritten(triedBy(file, "scheduled"), HANDED_IN)) {
    wrong.push("the scheduled handler hands in something else");
  }
  if (
    !isWritten(
      constantIn(file, "isKnownRoute"),
      "knownRoutes(() => createRouter({ routeTree }))",
    )
  ) {
    wrong.push("isKnownRoute is not this tree's routes");
  }
  return wrong;
}

const READERS: Readonly<Record<string, (file: ts.SourceFile) => string[]>> = {
  [SCHEDULED]: wrongInScheduled,
  [QUEUES]: wrongInQueues,
  [SERVER]: wrongInServer,
};

function wrongIn(tree: SourceTree, at: string): string[] {
  const file = tree.file(at);
  return file === undefined
    ? [`${at} is not there`]
    : [...wronglyTaken(file, TAKEN[at] ?? {}), ...(READERS[at]?.(file) ?? [])];
}

const TREE = appTree();

/**
The real file with one piece of it written another way.
*/
function wrongWith(at: string, from: string, to: string): string[] {
  const text = TREE.file(at)?.text ?? "";
  expect(text.split(from)).toHaveLength(2);
  return wrongIn(new SourceTree({ [at]: text.replace(from, () => to) }), at);
}

describe("the firings and the queue get their jobs from the dispatch", () => {
  it.each([
    ["imports each module's job through its door and runs it", SCHEDULED],
    ["runs the export's consumers unless a test hands in its own", QUEUES],
    [
      "has the Worker entry hand in the speed checks and the link opens' rollup, and nothing else",
      SERVER,
    ],
  ])("%s", (_name, at) => {
    expect(wrongIn(TREE, at)).toStrictEqual([]);
  });

  it.each([
    [
      SCHEDULED,
      "  sweepExports,\n  rescreen",
      "  // sweepExports,\n  rescreen",
    ],
    [SCHEDULED, "{ ...liveUpkeep, ...options?.upkeep }", "{ ...liveUpkeep }"],
    [
      SCHEDULED,
      "{ ...liveUpkeep, ...options?.upkeep }",
      "{ ...options?.upkeep, ...liveUpkeep }",
    ],
    [
      SCHEDULED,
      "runCron(cronName, reporter, upkeep)",
      "runCron(cronName, reporter, liveUpkeep)",
    ],
    [SCHEDULED, "() => forgetDeadClaims(db)", "() => undefined"],
    [
      SCHEDULED,
      'import { linkTypedGarments } from "../closet";',
      'import { linkTypedGarments } from "../closet/links";',
    ],
    [
      SCHEDULED,
      'import { sweepCopyrightHolds } from "../feed/moderation";',
      'import { sweepOther as sweepCopyrightHolds } from "../feed/moderation";',
    ],
    [QUEUES, ".batch(batch)", ".deadLetters(batch)"],
    [QUEUES, 'case "dialed-exports": {', 'case "dialed-exports": { return;'],
    [SERVER, "await handleQueueBatch(batch);", "handleQueueBatch(batch);"],
    [
      SERVER,
      "await handleScheduled(controller, {",
      "if (false) await handleScheduled(controller, {",
    ],
    [SERVER, "          rollupLinkOpens: liveLinkOpensRollup,\n", ""],
    [
      SERVER,
      "const isKnownRoute = knownRoutes(() => createRouter({ routeTree }));",
      "const isKnownRoute = () => true;",
    ],
  ])("refuses, in %s, %s written as %s", (at, from, to) => {
    expect(wrongWith(at, from, to).length).toBeGreaterThan(0);
  });

  it("refuses the two export queues' consumers the other way round", () => {
    const text = TREE.file(QUEUES)?.text ?? "";
    const swapped = text
      .replace("()).batch(", "()).other(")
      .replace("()).deadLetters(", "()).batch(")
      .replace("()).other(", "()).deadLetters(");
    expect(swapped).not.toBe(text);
    expect(wrongIn(new SourceTree({ [QUEUES]: swapped }), QUEUES)).toHaveLength(
      2,
    );
  });

  it("passes a job under a name of the file's own", () => {
    const text = (TREE.file(SCHEDULED)?.text ?? "")
      .replace(
        "import { linkTypedGarments }",
        "import { linkTypedGarments as link }",
      )
      .replace("linkProducts: linkTypedGarments", "linkProducts: link");
    expect(
      wrongIn(new SourceTree({ [SCHEDULED]: text }), SCHEDULED),
    ).toStrictEqual([]);
  });
});
