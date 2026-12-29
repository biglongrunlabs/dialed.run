import { afterAll } from "vitest";
import { z } from "zod";

import { env } from "../../src/env";
import {
  MEANT_SCANS,
  NO_CALLER,
  OWED_INDEXES,
  SMALL_TABLES,
} from "./known-scans";

/**
 * Every statement the app sends in a worker test, explained (#1338, design
 * 494). D1 bills the rows a statement walks, and a test's tables are too
 * small for a scan to show, so SQLite is asked instead: after each test
 * file, `EXPLAIN QUERY PLAN` runs on each statement the file made `src/`
 * send, with the values it was sent with, and a full read of a table that
 * `known-scans.ts` does not list fails the file.
 *
 * What a test itself sends is left alone: a test reads whole tables to see
 * what is in them. Who sent a statement is read off the stack.
 */

/**
 * One statement as the app sent it.
 */
interface Sent {
  readonly sql: string;
  readonly values: readonly unknown[];
  readonly at: string;
}

/**
A full read of a table, and where it was sent from.
*/
export interface Scan {
  readonly table: string;
  readonly at: string;
  /**
  SQLite's own line for it.
  */
  readonly plan: string;
  readonly sql: string;
}

const ROOT = new URL("../../", import.meta.url).pathname;

/**
 * Shared plumbing a statement passes through on its way out, the tests' own
 * spies among it: named only when nothing above it is on the stack.
 */
const PLUMBING =
  /^(?:src\/(?:env|lib\/sql)\/|test\/(?:d1-spy|before-write-batch)\.ts#)/u;

/**
 * Where a metered read is run a second time for its row count
 * (`counted-statement.ts`), once its caller is off the stack. The first run
 * is the one with a sender.
 */
const METER = "lib/sql/counted-statement.ts#";

/**
This file's own frames, on top of every stack it reads.
*/
const RECORDER = "test/platform/query-plans.ts#";

/**
 * One frame of a stack: the part of V8's own frame that is read here. An
 * awaited query's caller is on the stack because V8 rebuilds the frames
 * across an await.
 */
export interface Frame {
  getFileName: () => string | null | undefined;
  getFunctionName: () => string | null | undefined;
}

/**
The frames of this repo's own code, nearest first, each as `<file>#<function>`.
*/
function ownFrames(frames: readonly Frame[], root: string): string[] {
  return frames
    .map((frame) => ({ frame, path: frame.getFileName() ?? "" }))
    .filter(({ path }) => path.includes(root))
    .filter(({ path }) => !path.includes("/node_modules/"))
    .map(({ frame, path }) => {
      const [file = ""] = path
        .slice(path.indexOf(root) + root.length)
        .split("?", 1);
      return `${file}#${frame.getFunctionName() ?? "anonymous"}`;
    })
    .filter((own) => !own.startsWith(RECORDER));
}

/**
A place in the app, from `src/` down, as `known-scans.ts` writes one.
*/
const IN_SRC = /^src\/(.+)$/u;

/**
 * The place in `src/` that sent a statement, or nothing when a test did:
 * the nearest frame past the shared plumbing says which.
 */
export function senderOf(
  frames: readonly Frame[],
  root = ROOT,
): string | undefined {
  const own = ownFrames(frames, root);
  const nearest = own.find((frame) => !PLUMBING.test(frame)) ?? own[0];
  if (nearest === undefined) return NO_CALLER;
  const sender = IN_SRC.exec(nearest)?.[1];
  return sender?.startsWith(METER) === true ? undefined : sender;
}

/**
 * What a table is called in a plan, back to the table: SQLite names a scan
 * by the alias. A name that is neither a table nor an alias of one is a
 * subquery, a CTE or a list of values, which reads nothing of its own.
 */
function tableNamed(
  name: string,
  sql: string,
  tables: ReadonlySet<string>,
): string | undefined {
  if (tables.has(name)) return name;
  const aliased = sql.matchAll(
    new RegExp(String.raw`(\w+)"? (?:as )?"?${name}\b`, "giu"),
  );
  for (const [, table = ""] of aliased) {
    if (tables.has(table)) return table;
  }
  return undefined;
}

/**
 * A database's tables, and those of its indexes that hold only the rows a
 * `WHERE` picks.
 */
export interface Schema {
  readonly tables: ReadonlySet<string>;
  readonly partialIndexes: ReadonlySet<string>;
}

/**
 * The full reads in one statement's plan. SQLite writes `SCAN` for one, with
 * an index or without: a covering index walked from end to end is still
 * every row (#884). It writes `AUTOMATIC` when it builds an index for the
 * one statement, which reads every row to do it.
 *
 * Two scans are not full reads. A walk of a partial index reads only the
 * rows the index was made to hold. And `WHERE false`, which is what drizzle
 * writes for an empty list, reads nothing, though its plan says `SCAN`.
 */
export function scansIn(
  sent: Pick<Sent, "sql" | "at">,
  plan: readonly string[],
  { tables, partialIndexes }: Schema,
): Scan[] {
  if (/\bwhere \(?false\b/iu.test(sent.sql)) return [];
  const scans: Scan[] = [];
  for (const line of plan) {
    const read =
      /^SCAN (\w+)(?: USING (?:COVERING )?INDEX (\w+))?/u.exec(line) ??
      /^SEARCH (\w+) USING AUTOMATIC /u.exec(line);
    if (read === null) continue;
    const [, name = "", index = ""] = read;
    const table = tableNamed(name, sent.sql, tables);
    if (table === undefined || partialIndexes.has(index)) continue;
    scans.push({ table, at: sent.at, plan: line, sql: sent.sql });
  }
  return scans;
}

function isListed({ table, at }: Scan): boolean {
  return (
    Object.hasOwn(SMALL_TABLES, table) ||
    MEANT_SCANS.some((scan) => scan.table === table && scan.at === at) ||
    OWED_INDEXES.some((owed) => owed.table === table && owed.at.includes(at))
  );
}

/**
The most of a statement a failure quotes.
*/
const SQL_SHOWN = 300;

function described({ table, at, plan, sql }: Scan): string {
  return `${at} reads all of ${table} (${plan}): ${sql.slice(0, SQL_SHOWN)}`;
}

const ADVICE =
  "D1 bills every row walked. Give the read a WHERE an index leads with. If it needs a new index, or means to read the whole table, see test/platform/known-scans.ts.";

/**
 * What a D1 statement carries besides its methods, which its types leave
 * out: the runtime's own object, so parsed.
 */
const statementSchema = z.object({
  statement: z.string(),
  params: z.array(z.unknown()),
  dbSession: z.object({ fetcher: z.unknown() }),
});
const bindingSchema = z.object({ fetcher: z.unknown() });

function databases(): D1Database[] {
  return [env.DIALED_CORE, env.DIALED_WEATHER, env.DIALED_OPS];
}

/**
Frames to keep: an awaited query is a dozen of drizzle's own deep.
*/
const STACK_DEPTH = 50;

/**
What V8 adds to `Error`, which is no part of the language.
*/
interface V8Errors {
  stackTraceLimit: number;
  prepareStackTrace?:
    ((error: Error, sites: NodeJS.CallSite[]) => unknown) | undefined;
}

/**
 * The stack as V8 holds it, rather than as text: writing the text maps
 * every frame back to its TypeScript line, which is most of what a
 * recorded statement would cost, and only the file and function are read.
 */
function framesNow(): readonly Frame[] {
  const errors: V8Errors = Error;
  const limit = errors.stackTraceLimit;
  const prepare = errors.prepareStackTrace;
  let frames: readonly Frame[] = [];
  errors.stackTraceLimit = STACK_DEPTH;
  errors.prepareStackTrace = (_, sites) => {
    frames = sites;
  };
  // Reading the stack is what makes V8 hand the frames over.
  Reflect.get(new Error("where this statement was sent from"), "stack");
  errors.stackTraceLimit = limit;
  errors.prepareStackTrace = prepare;
  return frames;
}

/**
D1's four ways to send one statement.
*/
const SENDS = ["all", "raw", "run", "first"] as const;

/**
 * Records what is sent through any handle on any of the databases. The
 * runtime's own classes are what is patched, not the bindings: a session
 * and a bare binding share them, and a test's spies sit on the bindings.
 */
export class Recorder {
  /**
  What each database was sent, by the text of the statement.
  */
  private readonly sent = new Map<D1Database, Map<string, Sent>>();
  /**
  The same, by the one thing a statement and its database share.
  */
  private readonly sentTo = new Map<unknown, Map<string, Sent>>();
  /**
  D1's own `prepare`, taken before a test can spy on it.
  */
  private readonly prepare = new Map<D1Database, D1Database["prepare"]>();

  private readonly undo: (() => void)[] = [];

  private note(statements: readonly unknown[]): void {
    let at: string | undefined;
    for (const each of statements) {
      const { statement, params, dbSession } = statementSchema.parse(each);
      const sent = this.sentTo.get(dbSession.fetcher);
      // One place is enough, and most statements are sent many times: the
      // stack is read only while nothing in `src/` is known to send it.
      if (sent === undefined || sent.has(statement)) continue;
      at ??= senderOf(framesNow()) ?? "";
      if (at === "") return;
      sent.set(statement, { sql: statement, values: params, at });
    }
  }

  private statementOn(database: D1Database, sql: string): D1PreparedStatement {
    const prepare = this.prepare.get(database);
    if (prepare === undefined) throw new Error("the recorder never started");
    return prepare(sql);
  }

  private async schemaOf(database: D1Database): Promise<Schema> {
    const { results } = await this.statementOn(
      database,
      "select type, name, sql from sqlite_master",
    ).all<{ type: string; name: string; sql: string | null }>();
    const named = (type: string, pattern: RegExp) =>
      new Set(
        results
          .filter((row) => row.type === type && pattern.test(row.sql ?? ""))
          .map((row) => row.name),
      );
    return {
      tables: named("table", /./u),
      partialIndexes: named("index", /\bWHERE\b/iu),
    };
  }

  private async planOf(
    database: D1Database,
    { sql, values }: Sent,
  ): Promise<string[]> {
    if (!/^\s*(?:select|insert|update|delete|with)\b/iu.test(sql)) return [];
    try {
      const { results } = await this.statementOn(
        database,
        `EXPLAIN QUERY PLAN ${sql}`,
      )
        .bind(...values)
        .all<{ detail: string }>();
      return results.map(({ detail }) => detail);
    } catch (error: unknown) {
      // A test took the table away to see the read fail.
      if (String(error).includes("no such table")) return [];
      throw error;
    }
  }

  start(): void {
    for (const database of databases()) {
      const sent = new Map<string, Sent>();
      this.sent.set(database, sent);
      this.sentTo.set(bindingSchema.parse(database).fetcher, sent);
      this.prepare.set(database, database.prepare.bind(database));
    }
    const note = this.note.bind(this);
    const statements = classOf(env.DIALED_CORE.prepare("select 1"));
    for (const send of SENDS) {
      this.undo.push(
        wrap(statements, send, (statement) => {
          note([statement]);
        }),
      );
    }
    const sessions = classOf(env.DIALED_CORE.withSession());
    this.undo.push(
      wrap(sessions, "batch", (_, [batched]) => {
        note(z.array(z.unknown()).parse(batched));
      }),
    );
  }

  /**
  Puts D1's own methods back. What was recorded stays.
  */
  stop(): void {
    for (const undo of this.undo.splice(0)) undo();
  }

  /**
   * The full reads in all that was sent, listed or not. Safe to ask at any
   * point in a file.
   */
  async scans(): Promise<Scan[]> {
    const found = await Promise.all(
      Array.from(this.sent, async ([database, sent]) => {
        if (sent.size === 0) return [];
        const schema = await this.schemaOf(database);
        const scans = await Promise.all(
          Array.from(sent.values(), async (each) =>
            scansIn(each, await this.planOf(database, each), schema),
          ),
        );
        return scans.flat();
      }),
    );
    return found.flat();
  }
}

/**
What an object of the runtime's gets its methods from.
*/
function classOf(value: object): object {
  return z
    .custom<object>((it) => typeof it === "object" && it !== null)
    .parse(Reflect.getPrototypeOf(value));
}

/**
 * Makes `target[name]` call `before` with the object and the arguments
 * first. Returns what puts it back.
 */
function wrap(
  target: object,
  name: string,
  before: (self: unknown, args: readonly unknown[]) => void,
): () => void {
  const real: unknown = Reflect.get(target, name);
  if (typeof real !== "function") throw new TypeError(`D1 has no ${name}`);
  const set = (value: unknown) => {
    Object.defineProperty(target, name, {
      configurable: true,
      writable: true,
      value,
    });
  };
  set(function (this: unknown, ...args: unknown[]): unknown {
    before(this, args);
    const answer: unknown = Reflect.apply(real, this, args);
    return answer;
  });
  return () => {
    set(real);
  };
}

/**
Throws when a full read is one `known-scans.ts` does not list, and names each.
*/
export function failOnUnlisted(scans: readonly Scan[]): void {
  const unlisted = scans.filter((scan) => !isListed(scan));
  if (unlisted.length === 0) return;
  throw new Error(
    [...unlisted.map((scan) => described(scan)), ADVICE].join("\n"),
  );
}

/**
 * Every worker and acceptance test file runs recorded, and fails at its end
 * when the app sent a full read nobody listed. The setup file calls this
 * before each file, as it calls `refuseLikeR2`.
 *
 * Not under Stryker, which names its global before any setup file runs: a
 * mutant that drops a `WHERE` would fail here rather than in the test that
 * should see it.
 */
export function explainEveryStatement(): void {
  if ("__stryker__" in globalThis) return;
  const recorder = new Recorder();
  recorder.start();
  afterAll(async () => {
    failOnUnlisted(await recorder.scans());
  });
}
