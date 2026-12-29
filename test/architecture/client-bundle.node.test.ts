import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import {
  appTree,
  isNameOf,
  isRunAtLoad,
  SourceTree,
  takenBy,
} from "./source-tree";

/**
 * What keeps server-only code out of the client bundle (R-50).
 *
 * **The mechanism is narrower than it looks, and knowing which one it is
 * decides what a fix has to do.** The Start plugin replaces a
 * `createServerFn` handler *body*, and rollup then shakes out everything
 * only that body used — verified against the shipped chunk, which contains
 * no `onConflictDoUpdate`, no `INSERT OR IGNORE`, and not even the
 * `PARSE_FAILURE_MESSAGE` string constant from `runs/parsers/shared.ts`.
 *
 * What it does *not* shake is a **module-scope call it cannot prove pure**.
 * Two of those were holding ~89 kB — a quarter of the client entry chunk —
 * for every visitor:
 *
 * - `const xmlParser = new XMLParser({…})` in `runs/parsers/shared.ts`,
 *   which kept `fast-xml-parser` and its four dependencies (~63 kB);
 * - the 23 `sqliteTable(…)` calls across `src/db/schema-*.ts`, which kept
 *   drizzle's column builders and the schema itself (~7 kB), and through
 *   `runs/inputs.ts` → `runs/imports/imports.ts` the Garmin FIT SDK with them
 *   (~19 kB more once that edge was cut).
 *
 * **Nothing failed while that was true**, which is why it went unnoticed
 * for the whole build-out: `cloudflare:workers` is externalised rather than
 * bundled, so the symptom CLAUDE.md documents — a broken `npm run build` —
 * only ever fires for the binding import, never for the hundreds of
 * kilobytes behind it.
 *
 * These assertions pin the two fixes. They are a proxy, not the real
 * check: the honest one reads the built chunk and is `npm run
 * check:bundle`, which runs after every build.
 *
 * The parsers read XML with `sax` now, so the parser rule is about any
 * package: nothing in `runs/parsers` calls or constructs one at load.
 */
const PARSERS = "src/modules/runs/parsers/";
const INPUTS = "src/modules/runs/inputs.ts";
const IMPORTS = "src/modules/runs/imports";
const LIMITS = "src/modules/runs/upload-limits";
const TABLE = { from: "drizzle-orm/sqlite-core", name: "sqliteTable" };

const PURE = /^\/\*\s*[#@]__PURE__\s*\*\/$/u;

function lineOf(node: ts.Node): string {
  const file = node.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(node.getStart());
  return `${file.fileName}:${String(line + 1)}`;
}

/**
Each call or construction a file makes as it loads.
*/
function madeAtLoad(
  file: ts.SourceFile,
): (ts.CallExpression | ts.NewExpression)[] {
  return pickNodes(file, (node) =>
    (ts.isCallExpression(node) || ts.isNewExpression(node)) && isRunAtLoad(node)
      ? node
      : undefined,
  );
}

function isMarkedPure(node: ts.Node): boolean {
  const text = node.getSourceFile().text;
  // On the line of the `=` before it, or on one of its own.
  const start = node.getFullStart();
  return [
    ...(ts.getTrailingCommentRanges(text, start) ?? []),
    ...(ts.getLeadingCommentRanges(text, start) ?? []),
  ].some(({ pos, end }) => PURE.test(text.slice(pos, end)));
}

function tablesIn(tree: SourceTree): ts.Node[] {
  return tree.naming(TABLE.name).flatMap((file) => {
    const taken = takenBy(file);
    return madeAtLoad(file).filter((made) =>
      isNameOf(made.expression, taken, TABLE),
    );
  });
}

function unmarkedTablesIn(tree: SourceTree): string[] {
  return tablesIn(tree)
    .filter((table) => !isMarkedPure(table))
    .map((table) => lineOf(table));
}

/**
The first name of what is called: `sax` of `sax.parser(…)`.
*/
function rootOf(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  return ts.isPropertyAccessExpression(expression) ||
    ts.isElementAccessExpression(expression) ||
    ts.isCallExpression(expression)
    ? rootOf(expression.expression)
    : undefined;
}

/**
Each line of the parsers that sets a package going as it loads.
*/
function packagesStartedIn(tree: SourceTree): string[] {
  return tree.paths
    .filter((at) => at.startsWith(PARSERS))
    .flatMap((at) => tree.file(at) ?? [])
    .flatMap((file) => {
      const packages = new Set(
        takenBy(file)
          .filter(({ from }) => !from.startsWith("src/"))
          .map(({ local }) => local),
      );
      return madeAtLoad(file)
        .filter(({ expression }) => {
          const root = rootOf(expression);
          return root !== undefined && packages.has(root);
        })
        .map((made) => lineOf(made));
    });
}

/**
The modules the import form's schema takes from.
*/
function takenByInputs(tree: SourceTree): string[] {
  const file = tree.file(INPUTS);
  return file === undefined ? [] : takenBy(file).map(({ from }) => from);
}

function doesReachImports(tree: SourceTree): boolean {
  return takenByInputs(tree).some(
    (from) => from === IMPORTS || from.startsWith(`${IMPORTS}/`),
  );
}

describe("the client bundle carries no server-only code", () => {
  const app = appTree();

  it("finds what it is meant to be checking", () => {
    // A scan that found nothing would pass everything below.
    const schemas = new Set(
      tablesIn(app).map((table) => table.getSourceFile().fileName),
    );
    const declared = app.paths.filter((at) => at.startsWith("src/db/schema-"));
    expect(declared.length).toBeGreaterThanOrEqual(3);
    expect(declared.filter((at) => !schemas.has(at))).toStrictEqual([]);
    const parsers = app.paths.filter((at) => at.startsWith(PARSERS));
    expect(parsers.length).toBeGreaterThanOrEqual(3);
  });

  it("marks every drizzle table constructor pure", () => {
    // `sqliteTable(…)` builds an object and touches nothing, but rollup
    // cannot know that, so an un-annotated call is a side effect it must
    // keep — and keeping one keeps the whole module, the whole schema, and
    // drizzle's column builders.
    expect(
      unmarkedTablesIn(app),
      "a sqliteTable() without /*#__PURE__*/ ships to the browser",
    ).toStrictEqual([]);
  });

  it("starts no parser at module scope", () => {
    // Built inside the function that parses instead. The caller is a queue
    // consumer handling one file per message, so per-call costs nothing.
    expect(packagesStartedIn(app)).toStrictEqual([]);
  });

  it("keeps the upload limits off the path that reaches the schema", () => {
    // `runs/inputs.ts` is genuinely client-side — the forms contract runs
    // one schema on both sides — so anything it imports is too. It used to
    // take `MAX_IMPORT_BYTES` and `ImportUploadError` from `./imports`,
    // which reaches `db/schema-core` and the FIT/GPX/TCX parsers: one
    // constant and one empty error class, holding the Garmin SDK in the
    // browser.
    expect(doesReachImports(app)).toBe(false);
    // Stryker's rewrite of the file hides it from the scan.
    expect(takenByInputs(app).includes(LIMITS)).toBe(
      app.paths.includes(INPUTS),
    );
  });

  it.each([
    ["exported by default", "export default sqliteTable('a', {});"],
    ["with its type", "export const a: Table = sqliteTable('a', {});"],
    ["inside an object", "export const all = { a: sqliteTable('a', {}) };"],
    [
      "marked with something else",
      "const a = /* pure */ sqliteTable('a', {});",
    ],
  ])("sees an unmarked table %s", (_how, source) => {
    const tree = new SourceTree({
      "src/lib/planted.ts": `import { sqliteTable } from "drizzle-orm/sqlite-core";\n${source}`,
    });
    expect(unmarkedTablesIn(tree)).toStrictEqual(["src/lib/planted.ts:2"]);
  });

  it("sees an unmarked table built under another name", () => {
    const tree = new SourceTree({
      "src/lib/planted.ts":
        'import { sqliteTable as table } from "drizzle-orm/sqlite-core";\nconst a = table("a", {});',
    });
    expect(unmarkedTablesIn(tree)).toStrictEqual(["src/lib/planted.ts:2"]);
  });

  it("leaves a marked table, and one a function builds", () => {
    const tree = new SourceTree({
      "src/lib/planted.ts": [
        'import { sqliteTable } from "drizzle-orm/sqlite-core";',
        "const a = /*#__PURE__*/ sqliteTable('a', {});",
        "const b = /* @__PURE__ */ sqliteTable('b', {});",
        "const c = () => sqliteTable('c', {});",
      ].join("\n"),
    });
    expect(unmarkedTablesIn(tree)).toStrictEqual([]);
  });

  it.each([
    "const parser = new Decoder(bytes);",
    "const Parser = { of: [new Decoder(bytes)] };",
    "export const parser = sax.parser(true);",
    "const all = { xml: sax.parser(true) };",
    "class Reader { static parser = new Decoder(bytes); }",
    "sax.parser(true);",
  ])("sees a parser started at module scope: %s", (source) => {
    const at = `${PARSERS}planted.ts`;
    const tree = new SourceTree({
      [at]: `import { Decoder } from "@garmin/fitsdk"; import sax from "sax";\n${source}`,
    });
    expect(packagesStartedIn(tree)).toStrictEqual([`${at}:2`]);
  });

  it.each([
    "function parse() { return new Decoder(bytes); }",
    "class Reader { parser = sax.parser(true); }",
    "const limits = new Map();",
  ])("leaves a parser started on call: %s", (source) => {
    const tree = new SourceTree({
      [`${PARSERS}planted.ts`]: `import { Decoder } from "@garmin/fitsdk"; import sax from "sax";\n${source}`,
    });
    expect(packagesStartedIn(tree)).toStrictEqual([]);
  });

  it.each([
    'import { MAX } from "./imports";',
    'import { MAX } from "./imports/imports";',
    'export { MAX } from "@/modules/runs/imports";',
    'const { MAX } = await import("./imports");',
  ])("sees the import form reaching the parsers: %s", (source) => {
    expect(doesReachImports(new SourceTree({ [INPUTS]: source }))).toBe(true);
  });
});
