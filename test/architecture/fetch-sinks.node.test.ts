/**
 * **Only the files `eslint/fetch-sinks-data.ts` lists reach the network.**
 *
 * Law 4 asks every outbound call for a timeout and a parsed answer, and
 * that is only checkable where the calls are known. The registry lists
 * every file that calls a `fetch`, and this test holds it to the
 * source both ways: a file that starts calling out fails until it has a
 * row, and a row whose file stopped fails until it goes. The global
 * `fetch` is called in one file, the door (`src/lib/outbound.ts`, #2438),
 * which ESLint's `no-restricted-globals` holds at the line and this checks
 * too. Each row names the files that hand its sink the door, and no file
 * makes a door that no row names.
 *
 * A sink is a file that calls a fetch: the global one, or one it holds
 * as a parameter or variable typed `typeof fetch` or defaulted to the
 * global. The sinks are exactly the registry's sink rows, and every such
 * call passes a `signal`, so one timed call in a file does not vouch for
 * another. A row's facts are read against its parsed file: the hosts it
 * names are the only ones the code writes an `https://` address for, the
 * timeout it names is all the file hands `AbortSignal.timeout`, and the
 * file that reads its answer imports it. Each call a row names is a
 * function its file writes, a counted call's receipt is spent where the
 * row says, and every receipt spent in `src` is one a row names.
 *
 * In the `node` project because it reads the source tree from disk and
 * asks ESLint for its config.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { ESLint, Linter, type Rule, type Scope } from "eslint";
import ts from "typescript";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { fetchingLibraries } from "../../eslint/fetch-sinks";
import {
  bindingSinks,
  fetchSinks,
  type FetchRow,
  type SinkCall,
} from "../../eslint/fetch-sinks-data";
import { parse, pickNodes } from "../../scripts/diagrams/syntax";
import {
  lastNameOf,
  membersReadAt,
  namesHolding,
  takenBy,
  textOf,
  unwrapped,
  wordAt,
} from "./source-tree";

const RULE = "no-restricted-globals";

/**
The one file that calls the global `fetch`.
*/
const DOOR = "src/lib/outbound.ts";

const linter = new Linter();

/**
 * Where `code` uses the global `fetch` as a value: a call, a default, an
 * argument. Read by ESLint's own scope analysis, so a method named
 * `fetch`, a key named `fetch` and `typeof fetch` in a type are not uses.
 */
function globalFetchUses(code: string): number {
  return linter
    .verify(
      code,
      {
        files: ["**/*.{ts,tsx}"],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        rules: { [RULE]: ["error", "fetch"] },
      },
      { filename: "probe.tsx" },
    )
    .filter((message) => message.ruleId === RULE).length;
}

const GLOBALS = new Set(["globalThis", "self", "window"]);

/**
 * `fetch` reached as a property of the global object, which no scope
 * sees: `globalThis.fetch`, `self["fetch"]` with the name written as a
 * string, `window.self.fetch`, and `{ fetch: f } = window` as a variable,
 * a parameter's default or an assignment. In a type, `typeof
 * globalThis.fetch` counts too: a value of it is a fetch.
 */
function isGlobalReach(node: ts.Node): boolean {
  if (ts.isQualifiedName(node)) {
    const { left, right } = node;
    const of = ts.isIdentifier(left) ? left : left.right;
    return right.text === "fetch" && GLOBALS.has(of.text);
  }
  return membersReadAt(node).some(
    ({ name, of = "" }) => name === "fetch" && GLOBALS.has(of),
  );
}

function doesReachThroughGlobal(source: string): boolean {
  if (!source.includes("fetch")) return false;
  const file = parse("probe.tsx", source);
  return pickNodes(file, (node) => isGlobalReach(node) || undefined).length > 0;
}

const fetchName = z.object({
  type: z.literal("Identifier"),
  name: z.literal("fetch"),
});

/**
A value that is the global fetch: `fetch`, or `x ?? fetch`.
*/
const fetchValue = z.union([
  fetchName,
  z.object({ type: z.literal("LogicalExpression"), right: fetchName }),
]);

/**
A binding typed `typeof fetch`.
*/
const typeofFetch = z.object({
  type: z.literal("TSTypeQuery"),
  exprName: fetchName,
});

const typedAsFetch = z.object({
  typeAnnotation: z.object({ typeAnnotation: typeofFetch }),
});

/**
A binding defaulted to the global fetch: `{ f = fetch }`, `(f = fetch)`.
*/
const defaultedToFetch = z.object({
  parent: z.object({ type: z.literal("AssignmentPattern"), right: fetchValue }),
});

const declaredAsFetch = z.object({
  type: z.literal("VariableDeclarator"),
  init: fetchValue,
});

/**
 * The name a fetch goes by where it is taken off an object, whose type
 * says it is one and may be written in another file.
 */
const HANDED_IN = "fetchImpl";

/**
Whether a variable holds a fetch, read from its name or how it is declared.
*/
function doesHoldFetch(variable: Scope.Variable): boolean {
  return (
    variable.name === HANDED_IN ||
    variable.defs.some(
      (def) =>
        typedAsFetch.safeParse(def.name).success ||
        defaultedToFetch.safeParse(def.name).success ||
        declaredAsFetch.safeParse(def.node).success,
    )
  );
}

function variableNamed(
  scope: Scope.Scope,
  name: string,
): Scope.Variable | undefined {
  for (let at: Scope.Scope | null = scope; at !== null; at = at.upper) {
    const variable = at.set.get(name);
    if (variable !== undefined) return variable;
  }
  return undefined;
}

const abortSignalTimeout = z.object({
  type: z.literal("MemberExpression"),
  object: z.object({ name: z.literal("AbortSignal") }),
  property: z.object({ name: z.literal("timeout") }),
});

const timeoutCall = z.object({
  type: z.literal("CallExpression"),
  callee: abortSignalTimeout,
});

const signalHandedIn = z.object({
  type: z.literal("Identifier"),
  name: z.string().refine((name) => name !== "undefined"),
});

const signalKey = z.object({
  type: z.literal("Identifier"),
  name: z.literal("signal"),
});

const signalProperty = z.object({
  type: z.literal("Property"),
  key: signalKey,
  value: z.union([timeoutCall, signalHandedIn]),
});

const objectLiteral = z.object({
  type: z.literal("ObjectExpression"),
  properties: z.array(z.unknown()),
});

/**
Whether a fetch's options carry a `signal`: a timeout, or one handed in.
*/
function isSignalled(options: unknown): boolean {
  const parsed = objectLiteral.safeParse(options);
  return (
    parsed.success &&
    parsed.data.properties.some(
      (property) => signalProperty.safeParse(property).success,
    )
  );
}

/**
 * Reports each call to a fetch, the global one (a name no scope declares)
 * or one held in a binding, and says whether it passes a signal.
 */
const fetchCallsRule: Rule.RuleModule = {
  meta: {
    type: "problem",
    schema: [],
    messages: { signalled: "a timed fetch", unsignalled: "an untimed fetch" },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier") return;
        const variable = variableNamed(
          context.sourceCode.getScope(node),
          node.callee.name,
        );
        const isFetch =
          variable === undefined
            ? node.callee.name === "fetch"
            : doesHoldFetch(variable);
        if (!isFetch) return;
        context.report({
          node,
          messageId: isSignalled(node.arguments[1])
            ? "signalled"
            : "unsignalled",
        });
      },
    };
  },
};

const CALLS = "probe/fetch-calls";

/**
The lines of `code` that call a fetch, and of those the ones with no signal.
*/
function fetchCalls(code: string): { calls: number[]; untimed: number[] } {
  const messages = linter
    .verify(
      code,
      {
        files: ["**/*.{ts,tsx}"],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { probe: { rules: { "fetch-calls": fetchCallsRule } } },
        rules: { [CALLS]: "error" },
      },
      { filename: "probe.tsx" },
    )
    .filter((message) => message.ruleId === CALLS);
  return {
    calls: messages.map((message) => message.line),
    untimed: messages
      .filter((message) => message.messageId === "unsignalled")
      .map((message) => message.line),
  };
}

/**
Whether the file at `reader` takes anything from the one at `file`.
*/
function doesImport(reader: string, file: string): boolean {
  const from = file.replace(/(?:\/index)?\.tsx?$/u, "");
  return takenBy(parse(reader, read(reader))).some(
    (taken) => taken.from === from,
  );
}

function sourceFiles(): string[] {
  return readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => path.posix.join("src", file.split(path.sep).join("/")))
    .filter((file) => !file.startsWith("src/db/migrations/"));
}

/**
Each value a file hands `AbortSignal.timeout`, once, as it is written.
*/
function timeoutsIn(file: ts.SourceFile): Set<string> {
  return new Set(
    pickNodes(file, (node) => {
      if (!ts.isCallExpression(node)) return;
      const isTimeout = membersReadAt(unwrapped(node.expression)).some(
        ({ name, of }) => name === "timeout" && of === "AbortSignal",
      );
      return isTimeout ? (node.arguments[0]?.getText() ?? "") : undefined;
    }),
  );
}

/**
Each host the code writes an `https://` address for. One a template fills in
answers as the text before the hole, which no row names.
*/
function hostsIn(file: ts.SourceFile): Set<string> {
  return new Set(
    pickNodes(file, wordAt).flatMap((word) =>
      Array.from(
        word.matchAll(/https:\/\/([^/?#\s]*)/gu),
        ([, host = ""]) => host,
      ),
    ),
  );
}

function isFunction(value: ts.Expression | undefined): boolean {
  if (value === undefined) return false;
  const written = unwrapped(value);
  return ts.isArrowFunction(written) || ts.isFunctionExpression(written);
}

/**
The name of each function a file writes out: declared, a method, or held by a
variable or a key. A type's method, with no body, is not one.
*/
function functionsIn(file: ts.SourceFile): Set<string> {
  return new Set(
    pickNodes(file, (node) => {
      if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) {
        return node.body && node.name && textOf(node.name);
      }
      const isHolder =
        ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node);
      return isHolder && isFunction(node.initializer)
        ? textOf(node.name)
        : undefined;
    }),
  );
}

/**
The names the deployment's variables have in `src/env/env.d.ts`: each optional
string a type there declares.
*/
function optionalStringsIn(file: ts.SourceFile): Set<string> {
  return new Set(
    pickNodes(file, (node) =>
      ts.isPropertySignature(node) &&
      node.questionToken !== undefined &&
      node.type?.kind === ts.SyntaxKind.StringKeyword
        ? textOf(node.name)
        : undefined,
    ),
  );
}

/**
Whether a file takes the platform binding `name` from `src/env`, under any
name, and uses it.
*/
function doesUseBinding(file: ts.SourceFile, name: string): boolean {
  const locals = new Set(
    takenBy(file)
      .filter((taken) => taken.from === "src/env" && taken.name === name)
      .map(({ local }) => local),
  );
  return pickNodes(file, (node) => {
    if (!ts.isIdentifier(node) || !locals.has(node.text)) return;
    const { parent } = node;
    const isNaming =
      !ts.isShorthandPropertyAssignment(parent) &&
      "name" in parent &&
      parent.name === node;
    return isNaming || ts.isImportSpecifier(parent) ? undefined : node;
  }).some(Boolean);
}

function byName(a: string, b: string): number {
  return a.localeCompare(b);
}

const rows: [string, FetchRow][] = Object.entries(fetchSinks);

/**
The file that mints receipts, and spends them for its callers.
*/
const LIMITER = "src/modules/ops/limits/rate-limit.ts";

/**
The kinds a source spends a receipt as, one per `spendReceipt` call. One
that is not a plain string answers as it is written, which no row names.
*/
function spentIn(source: string): string[] {
  return namesHandedTo(source, SPEND);
}

/**
The second argument of each call to `called`, whatever it is imported as:
the text of a plain string, or the argument as it is written.
*/
function namesHandedTo(source: string, called: string): string[] {
  if (!source.includes(called)) return [];
  const file = parse("probe.ts", source);
  const holders = namesHolding(file, called);
  return pickNodes(file, (node) => {
    if (
      !ts.isCallExpression(node) ||
      !holders.has(lastNameOf(node.expression) ?? "")
    ) {
      return;
    }
    const kind = node.arguments[1];
    return kind !== undefined && ts.isStringLiteralLike(kind)
      ? kind.text
      : node.getText();
  });
}

const SPEND = "spendReceipt";

function spends(file: string): string[] {
  return spentIn(read(file));
}

function callsOf(row: FetchRow): readonly SinkCall[] {
  return row.calls ?? [];
}

function isCounted(
  entry: SinkCall,
): entry is Extract<SinkCall, { counted: unknown }> {
  return "counted" in entry;
}

function read(file: string): string {
  return readFileSync(file, "utf8");
}

function parsed(file: string): ts.SourceFile {
  return parse(file, read(file));
}

describe("the fetch registry", () => {
  const files = sourceFiles();
  // Parsed only where the word appears: a file without it cannot use it.
  const mentioning = files
    .map((file) => [file, read(file)] as const)
    .filter(([, source]) => /fetch/iu.test(source));
  // What the door passes on carries its caller's own signal.
  const callers = mentioning.filter(([file]) => file !== DOOR);

  it("has one file use the global fetch, the door", () => {
    const using = mentioning
      .filter(([, source]) => globalFetchUses(source) > 0)
      .map(([file]) => file);
    expect(using).toStrictEqual([DOOR]);
  });

  it("has a sink row for exactly the files that call a fetch", () => {
    const calling = callers
      .filter(([, source]) => fetchCalls(source).calls.length > 0)
      .map(([file]) => file);
    expect(calling).toContain("src/modules/enrichment/firecrawl.ts");
    expect(calling.toSorted(byName)).toStrictEqual(
      rows.map(([file]) => file).toSorted(byName),
    );
  });

  it("gives every fetch call a signal", () => {
    const untimed = callers.flatMap(([file, source]) =>
      fetchCalls(source).untimed.map((line) => `${file}:${String(line)}`),
    );
    expect(untimed).toStrictEqual([]);
  });

  it("has every door handed in by the files its sink's row names", () => {
    const handed = callers.flatMap(([file, source]) =>
      namesHandedTo(source, "outboundFetch").map(
        (caller) => `${file} ${caller}`,
      ),
    );
    expect(handed).toContain("src/modules/runs/strava/api-from-env.ts strava");
    const named = rows.flatMap(([, { caller, handedBy }]) =>
      handedBy.map((file) => `${file} ${caller}`),
    );
    expect(new Set(handed)).toStrictEqual(new Set(named));
  });

  it("has no file reach fetch through the global object", () => {
    const reaching = files.filter((file) => doesReachThroughGlobal(read(file)));
    expect(reaching).toStrictEqual([]);
  });

  it.each(rows)("finds %s as its row describes it", (file, row) => {
    const source = parsed(file);
    expect(timeoutsIn(source)).toStrictEqual(new Set([row.timeout]));
    if (row.hosts !== "any public host") {
      const hosts = hostsIn(parsed(row.hostsIn ?? file));
      expect(hosts).toStrictEqual(new Set(row.hosts));
    }
    if ("movedBy" in row) {
      expect(optionalStringsIn(parsed("src/env/env.d.ts"))).toContain(
        row.movedBy,
      );
    }
    if (row.parsed !== "here") {
      expect(doesImport(row.parsed.by, file)).toBe(true);
    }
    const written = functionsIn(source);
    for (const entry of callsOf(row)) {
      for (const name of entry.names) expect(written).toContain(name);
      if (isCounted(entry)) {
        expect(spends(entry.spentIn ?? file)).toContain(entry.counted);
      }
    }
  });

  it("names every receipt a sink spends", () => {
    const spent = files
      .filter((file) => file !== LIMITER)
      .flatMap((file) => spends(file).map((kind) => `${file} ${kind}`));
    expect(spent).toContain(
      "src/modules/runs/strava/api.ts strava-connect-runner",
    );
    const named = [
      ...rows.map(([file, row]) => [file, callsOf(row)] as const),
      ...Object.entries(bindingSinks).map(
        ([file, row]) => [file, row.calls] as const,
      ),
    ].flatMap(([file, calls]) =>
      calls
        .filter((entry) => isCounted(entry))
        .map((entry) => `${entry.spentIn ?? file} ${entry.counted}`),
    );
    expect(new Set(spent)).toStrictEqual(new Set(named));
  });

  it.each(Object.entries(bindingSinks))(
    "reads %s's binding sink against its file",
    (file, row) => {
      const source = parsed(file);
      expect(doesUseBinding(source, row.binding)).toBe(true);
      const written = functionsIn(source);
      for (const entry of row.calls) {
        for (const name of entry.names) expect(written).toContain(name);
        expect(spends(file)).toContain(entry.counted);
      }
    },
  );

  it("names the calls of every sink", () => {
    const unnamed = rows
      .filter(([, row]) => row.calls === undefined)
      .map(([file]) => file);
    expect(unnamed).toStrictEqual([]);
  });

  it("lists only libraries the app depends on", () => {
    const manifest = z
      .object({ dependencies: z.record(z.string(), z.string()) })
      .parse(JSON.parse(read("package.json")));
    expect(
      Object.keys(fetchingLibraries).filter(
        (library) => manifest.dependencies[library] === undefined,
      ),
    ).toStrictEqual([]);
  });
});

function probe(code: string): ts.SourceFile {
  return parse("src/a/probe.ts", code);
}

describe("a row's facts", () => {
  it.each([
    ["f(u, { signal: AbortSignal.timeout(T) });", ["T"]],
    ["AbortSignal\n  .timeout(\n    o.ms ?? T,\n  );", ["o.ms ?? T"]],
    ['AbortSignal["timeout"](T);', ["T"]],
    [
      "AbortSignal.timeout(T);\nAbortSignal.timeout(T * 100);",
      ["T", "T * 100"],
    ],
    ['const said = "AbortSignal.timeout(T)"; // AbortSignal.timeout(T)', []],
    ["other.timeout(T);", []],
  ])("reads the timeouts of: %s", (code, timeouts) => {
    expect(timeoutsIn(probe(code))).toStrictEqual(new Set(timeouts));
  });

  it.each([
    ['const at = "https://api.one.com";', ["api.one.com"]],
    ["const at = `https://api.one.com/v1/${id}`;", ["api.one.com"]],
    [
      'f("https://api.one.com?a=1", "https://two.com/b");',
      ["api.one.com", "two.com"],
    ],
    [
      'const at = "https://api.one.com.other.net/v1";',
      ["api.one.com.other.net"],
    ],
    ["const at = `https://${host}/v1`;", [""]],
    ["// https://api.one.com\nconst at = 1;", []],
  ])("reads the hosts of: %s", (code, hosts) => {
    expect(hostsIn(probe(code))).toStrictEqual(new Set(hosts));
  });

  it.each([
    "export async function send() {}",
    "const send = async () => {};",
    "const api = { async send() {} };",
    "const api = { send: function () {} };",
    "class Api { send() {} }",
  ])("finds the function in: %s", (code) => {
    expect(functionsIn(probe(code))).toStrictEqual(new Set(["send"]));
  });

  it.each([
    'import { send } from "./other";',
    'throw new Error("send failed");',
    "interface Api { send(): void }",
    "const send = 1;",
    "send();",
    "// function send() {}",
  ])("finds no function in: %s", (code) => {
    expect(functionsIn(probe(code))).toStrictEqual(new Set());
  });

  it("reads a deployment's variable by its whole name, as an optional string", () => {
    const names = optionalStringsIn(
      probe(
        "interface Env {\n  // OLD_ORIGIN?: string\n  MY_ORIGIN?: string;\n  PORT?: number;\n  KEY: string;\n}",
      ),
    );
    expect(names).toStrictEqual(new Set(["MY_ORIGIN"]));
  });

  it.each([
    'import { cache } from "../env";\nconst deps = { edge: cache };',
    'import { cache } from "../env";\nconst deps = { cache };',
    'import { cache as edge } from "@/env";\nedge.purge([]);',
  ])("finds a binding used: %s", (code) => {
    expect(doesUseBinding(probe(code), "cache")).toBe(true);
  });

  it.each([
    'import { cache } from "../env";',
    'import { cache } from "../env";\nconst deps = { cache: 1 };\ndeps.cache;',
    'import { cache } from "../other";\ncache.purge([]);',
    'const said = "cache";',
  ])("finds no binding used: %s", (code) => {
    expect(doesUseBinding(probe(code), "cache")).toBe(false);
  });
});

describe("ESLint's fetch rule", () => {
  const eslint = new ESLint();

  const ruleSchema = z.object({ rules: z.record(z.string(), z.unknown()) });

  async function ruleFor(file: string): Promise<unknown> {
    const config: unknown = await eslint.calculateConfigForFile(file);
    return ruleSchema.parse(config).rules[RULE];
  }

  it("refuses the global fetch outside the door", async () => {
    for (const file of [
      "src/modules/feed/functions.ts",
      "src/modules/runs/strava/api.ts",
    ]) {
      expect(await ruleFor(file)).toStrictEqual([
        2,
        expect.objectContaining({ name: "fetch" }),
      ]);
    }
  });

  it("allows it in the door", async () => {
    expect(await ruleFor(DOOR)).toStrictEqual([
      0,
      expect.objectContaining({ name: "fetch" }),
    ]);
  });

  it("would catch a call, a default and a handed-on fetch", () => {
    expect(globalFetchUses("/* eslint-disable */ const a = 1;")).toBe(0);
    expect(globalFetchUses('await fetch("https://example.com");')).toBe(1);
    expect(globalFetchUses("function a(f = fetch) { return f; }")).toBe(1);
    expect(globalFetchUses("const b = { fetchImpl: deps.f ?? fetch };")).toBe(
      1,
    );
    expect(globalFetchUses("const c = { fetch };")).toBe(1);
  });

  it("does not count a type, a method or a key named fetch", () => {
    expect(globalFetchUses("type F = typeof fetch;")).toBe(0);
    expect(
      globalFetchUses("const o = { async fetch(r: Request) { return r; } };"),
    ).toBe(0);
    expect(globalFetchUses("const o = { fetch: forecast }; o.fetch();")).toBe(
      0,
    );
  });

  it.each([
    "globalThis.fetch(url)",
    "window . fetch",
    'self["fetch"](url)',
    "globalThis?.fetch(url)",
    "(globalThis as Deps).fetch(url)",
    "`${await self.fetch(url)}`",
    "window.self.fetch(url)",
    "globalThis.window.fetch(url)",
    "const { fetch: f } = globalThis;",
    "const { window: { fetch } } = globalThis;",
    "({ fetch: go } = globalThis);",
    "({ fetch } = window);",
    "function f({ fetch } = globalThis) {}",
    "const f = ({ fetch: go } = self) => go(url);",
    "const { deps: { fetch } = globalThis } = options;",
    "type Go = typeof globalThis.fetch;",
  ])("would catch fetch through the global object: %s", (source) => {
    expect(doesReachThroughGlobal(source)).toBe(true);
  });

  it.each([
    "globalThis.crypto",
    "const { fetch } = window.deps;",
    "function f({ fetch }) {}",
    "({ fetch: go } = deps);",
    "window[reach]",
    'const m = "globalThis.fetch";',
  ])("does not count: %s", (source) => {
    expect(doesReachThroughGlobal(source)).toBe(false);
  });

  it("would find a receipt spent however the call is written", () => {
    expect(spentIn('spendReceipt(receipt, "page-fetch");')).toStrictEqual([
      "page-fetch",
    ]);
    expect(
      spentIn('spendReceipt(\n  counted.receipt,\n  "page-fetch",\n);'),
    ).toStrictEqual(["page-fetch"]);
    expect(
      spentIn(
        'import { spendReceipt as spend } from "../ops/limits";\nspend(receipt, "page-fetch");',
      ),
    ).toStrictEqual(["page-fetch"]);
    expect(spentIn("spendReceipt(receipt, kind);")).toStrictEqual([
      "spendReceipt(receipt, kind)",
    ]);
    expect(spentIn('// spendReceipt(receipt, "page-fetch")')).toStrictEqual([]);
  });

  it("would find a fetch held in a binding, and one without a signal", () => {
    expect(
      fetchCalls("async function f(go: typeof fetch) { await go(u); }"),
    ).toStrictEqual({ calls: [1], untimed: [1] });
    expect(
      fetchCalls(
        "const { go = fetch } = o;\ngo(u, { signal: AbortSignal.timeout(T) });",
      ),
    ).toStrictEqual({ calls: [2], untimed: [] });
    expect(
      fetchCalls("function f({ fetchImpl }: Deps) { fetchImpl(u); }"),
    ).toStrictEqual({ calls: [1], untimed: [1] });
    expect(
      fetchCalls("function f(go = fetch) { go(u, { signal }); }"),
    ).toStrictEqual({ calls: [1], untimed: [] });
    expect(
      fetchCalls("const go = deps.go ?? fetch;\ngo(u, { signal: undefined });"),
    ).toStrictEqual({ calls: [2], untimed: [2] });
    expect(
      fetchCalls("fetch(u, { signal: AbortSignal.any([]) });"),
    ).toStrictEqual({ calls: [1], untimed: [1] });
    expect(
      fetchCalls("fetch(u, { timeout: AbortSignal.timeout(T) });"),
    ).toStrictEqual({ calls: [1], untimed: [1] });
  });

  it("does not count a call to anything else", () => {
    expect(
      fetchCalls(
        "o.fetch(u);\nfunction f(fetch: Getter) { fetch(u); }\nconst go = fetchPage;\ngo(u);",
      ),
    ).toStrictEqual({ calls: [], untimed: [] });
  });
});
