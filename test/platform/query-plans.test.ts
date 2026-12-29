import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runs } from "../../src/db/schema-core";
import { coreDb, env } from "../../src/env";
import { runInD1Scope } from "../../src/lib/sql/d1-session";
import { todayCounts } from "../../src/modules/ops/desk/desk";
import { retryPendingWeather } from "../../src/modules/weather/attach";
import { checkWeatherBacklog } from "../../src/modules/weather/backlog/backlog";
import {
  MEANT_SCANS,
  NO_CALLER,
  OWED_INDEXES,
  SMALL_TABLES,
} from "./known-scans";
import {
  failOnUnlisted,
  type Frame,
  Recorder,
  scansIn,
  senderOf,
  type Scan,
} from "./query-plans";

const ROOT = "/repo/";

/**
A stack from the nearest frame out: each a file and the function in it.
*/
type Called = readonly [file: string, name?: string];

function stackOf(...frames: readonly Called[]) {
  return frames.map(([file, name]): Frame => ({
    getFileName: () => `${ROOT}${file}`,
    getFunctionName: () => name,
  }));
}

const DRIZZLE: Called = ["node_modules/drizzle-orm/d1/session.js", "all"];
const A_TEST: Called = ["test/runs/list.test.ts"];

describe("who sent a statement", () => {
  it.each<[string, Called[], string]>([
    [
      "the nearest function of the app's",
      [
        DRIZZLE,
        ["src/modules/runs/list.ts", "listRuns"],
        ["src/routes/runs.ts", "page"],
        A_TEST,
      ],
      "modules/runs/list.ts#listRuns",
    ],
    [
      "the function that called a shared helper, not the helper",
      [
        DRIZZLE,
        ["src/lib/sql/keyed-read.ts", "hasRowWhere"],
        ["src/modules/runs/mine.ts", "isMine"],
        A_TEST,
      ],
      "modules/runs/mine.ts#isMine",
    ],
    [
      "the helper, when its caller is off the stack",
      [["src/lib/sql/keyed-read.ts", "hasRowWhere"]],
      "lib/sql/keyed-read.ts#hasRowWhere",
    ],
    [
      "a function with no name",
      [["src/modules/desk.ts"], A_TEST],
      "modules/desk.ts#anonymous",
    ],
    ["nobody, when only a library is on the stack", [DRIZZLE], NO_CALLER],
  ])("is %s", (_, frames, sender) => {
    expect(senderOf(stackOf(...frames), ROOT)).toBe(sender);
  });

  it.each<[string, Called[]]>([
    ["a test's own read", [DRIZZLE, A_TEST]],
    [
      "a test's read through the app's handle",
      [
        ["src/lib/sql/d1-session.ts", "RoutedDatabase.batch"],
        A_TEST,
        ["src/modules/runs/list.ts", "listRuns"],
      ],
    ],
    [
      "the second run that meters a read",
      [["src/lib/sql/counted-statement.ts", "Proxy.<anonymous>"]],
    ],
  ])("leaves out %s", (_, frames) => {
    expect(senderOf(stackOf(...frames), ROOT)).toBeUndefined();
  });
});

describe("a full read in a plan", () => {
  const schema = {
    tables: new Set(["runs", "imports"]),
    partialIndexes: new Set(["runs_waiting"]),
  };

  function tablesReadIn(plan: string, sql = 'select 1 from "runs"') {
    return scansIn({ sql, at: "here" }, [plan], schema).map(
      ({ table }) => table,
    );
  }

  it.each([
    ["a scan", "SCAN runs"],
    ["a scan through an index", "SCAN runs USING INDEX runs_user_started"],
    [
      "a scan that a covering index answers (#884)",
      "SCAN runs USING COVERING INDEX runs_user_started",
    ],
    [
      "an index built for the one statement",
      "SEARCH runs USING AUTOMATIC COVERING INDEX (user_id=?)",
    ],
  ])("is %s", (_, plan) => {
    expect(tablesReadIn(plan)).toStrictEqual(["runs"]);
  });

  it.each([
    ['select 1 from "runs" "mine"'],
    ["select 1 from runs AS mine"],
    ['select 1 from "imports" inner join "runs" "mine" on true'],
  ])("is of the table behind an alias: %s", (sql) => {
    expect(tablesReadIn("SCAN mine", sql)).toStrictEqual(["runs"]);
  });

  it.each([
    ["a search", "SEARCH runs USING INDEX runs_user_started (user_id=?)"],
    ["a walk of a partial index", "SCAN runs USING INDEX runs_waiting"],
    ["a scan of a subquery", "SCAN matched"],
    ["a scan of a list of values", "SCAN 3-ROW VALUES CLAUSE"],
    ["a scan of a JSON list", "SCAN json_each VIRTUAL TABLE INDEX 1:"],
  ])("is not %s", (_, plan) => {
    expect(tablesReadIn(plan)).toStrictEqual([]);
  });

  it("is not a read for an empty list, which drizzle writes as false", () => {
    expect(
      tablesReadIn("SCAN runs", 'select 1 from "runs" where false'),
    ).toStrictEqual([]);
  });
});

describe("the recorder", () => {
  let recorder: Recorder;

  beforeEach(() => {
    recorder = new Recorder();
    recorder.start();
  });

  afterEach(() => {
    recorder.stop();
  });

  async function places(): Promise<string[]> {
    const scans = await recorder.scans();
    return scans.map(({ table, at }) => `${table} ${at}`);
  }

  const BACKLOG = "runs modules/weather/backlog/backlog.ts#checkWeatherBacklog";

  it("names a full read the app sends, and the function that sent it", async () => {
    await checkWeatherBacklog([]);
    expect(await places()).toStrictEqual([BACKLOG]);
  });

  it("sees a read sent through a request's session", async () => {
    await runInD1Scope(undefined, () => checkWeatherBacklog([]));
    expect(await places()).toStrictEqual([BACKLOG]);
  });

  it("sees the statements of a batch", async () => {
    await todayCounts();
    expect(await places()).toContain(
      "gave_up modules/ops/desk/desk.ts#todayCounts",
    );
  });

  it("leaves out what a test sends itself", async () => {
    await coreDb().select().from(runs);
    await coreDb().batch([
      coreDb().select().from(runs).where(eq(runs.source, "manual")),
    ]);
    expect(await places()).toStrictEqual([]);
  });

  // Unbound, `weather_status = ?` proves nothing to SQLite, which then walks
  // every run; bound to 'pending', it may use the index of those rows alone.
  it("explains a statement with the values it was sent with", async () => {
    await retryPendingWeather(vi.fn());
    expect(await places()).toStrictEqual([]);
  });

  it("records nothing once stopped", async () => {
    recorder.stop();
    await checkWeatherBacklog([]);
    expect(await places()).toStrictEqual([]);
  });
});

describe("a file's end", () => {
  const scan: Scan = {
    table: "runs",
    at: "modules/runs/list.ts#listRuns",
    plan: "SCAN runs",
    sql: 'select "id" from "runs"',
  };

  it("fails on a full read nobody listed, and says where it is and what it reads", () => {
    expect(() => {
      failOnUnlisted([scan]);
    }).toThrow(
      /modules\/runs\/list\.ts#listRuns reads all of runs \(SCAN runs\): select "id" from "runs"\n.*known-scans\.ts/u,
    );
  });

  it.each<[string, Scan]>([
    ["a small table", { ...scan, table: "gave_up" }],
    [
      "a read that means to",
      {
        ...scan,
        table: "reports",
        at: "modules/safety/reports/reports.ts#reconcileUnhiddenReports",
      },
    ],
    [
      "a read that waits for an index",
      {
        ...scan,
        at: "modules/weather/backlog/backlog.ts#checkWeatherBacklog",
      },
    ],
  ])("lets %s through", (_, listed) => {
    expect(() => {
      failOnUnlisted([listed]);
    }).not.toThrow();
  });
});

describe("the lists", () => {
  const sources = import.meta.glob<string>("../../src/**/*.ts", {
    query: "?raw",
    import: "default",
  });

  it("name tables that exist", async () => {
    const { results } = await env.DIALED_CORE.prepare(
      "select name from sqlite_master where type = 'table'",
    ).all<{ name: string }>();
    const tables = new Set(results.map(({ name }) => name));
    const listed = [
      ...Object.keys(SMALL_TABLES),
      ...MEANT_SCANS.map(({ table }) => table),
      ...OWED_INDEXES.map(({ table }) => table),
    ];
    expect(listed.filter((name) => !tables.has(name))).toStrictEqual([]);
  });

  it.each(
    [
      ...MEANT_SCANS.map(({ at }) => at),
      ...OWED_INDEXES.flatMap(({ at }) => at),
    ].filter((at) => at !== NO_CALLER),
  )("name a function that exists: %s", async (at) => {
    const [file = "", name = ""] = at.split("#", 2);
    const text = await sources[`../../src/${file}`]?.();
    expect(text).toMatch(new RegExp(String.raw`\bfunction ${name}\b`, "u"));
  });

  it.each(OWED_INDEXES)(
    "keep $table's place only while no index leads with $columns",
    async ({ table, columns }) => {
      const { results } = await env.DIALED_CORE.prepare(
        "select i.name, group_concat(c.name) as columns from pragma_index_list(?) i, pragma_index_info(i.name) c group by i.name",
      )
        .bind(table)
        .all<{ name: string; columns: string }>();
      const leading = results.filter((index) =>
        `${index.columns},`.startsWith(`${columns.join(",")},`),
      );
      expect(leading).toStrictEqual([]);
    },
  );
});
