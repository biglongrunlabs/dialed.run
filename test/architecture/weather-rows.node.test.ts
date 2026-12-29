/**
 * A test puts a reading in the shared weather cache only through
 * `insertObservation` (`test/weather-rows.ts`, #1363).
 *
 * The cache has one writer, which stores an hour only once it has settled
 * (`src/modules/weather/settles.ts`, D-156), and its readers lean on that.
 * A test that inserts its own row can seed an hour production never holds,
 * and then pass against a reader that finds nothing in production (#1354,
 * #1370). The builder keeps the writer's rule; this keeps the builder the
 * only way in, for `test/`, `e2e/` and `acceptance/` alike.
 *
 * It fails:
 * - an insert given the table: `insert(weatherObservations)`, or a helper
 *   that names itself one (`insertRow(weatherObservations, …)`);
 * - `INSERT INTO weather_observations` as text;
 * - the writer's own `upsertRealObservation`, outside the module's tests in
 *   `test/weather/`: it stores what it is handed, and its caller is what
 *   checks the hour.
 *
 * The table and the writer are followed through an import's other name, a
 * destructuring and a variable (`namesHolding`). A table handed to a helper
 * that is not called an insert passes.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { lastNameOf, namesHolding, SourceTree, treeOf } from "./source-tree";

const TABLE = "weatherObservations";
const TABLE_IN_SQL = "weather_observations";
const WRITER = "upsertRealObservation";

const TEXT_INSERT =
  /insert\s+(?:or\s+\w+\s+)?into\s+[\\"'`]*weather_observations\b/iu;

/**
The builder, and each file with a reason to write a row without it.
*/
const ALLOWED: Readonly<Record<string, string>> = {
  "test/weather-rows.ts": "the builder itself",
  "test/weather/store.test.ts":
    "sends the migrated table a row it must refuse, past drizzle's schema",
};

/**
A string or a template as SQL reads it, with the table's name in its holes.
*/
function sqlOf(node: ts.Node, tables: ReadonlySet<string>): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return undefined;
  const pieces = node.templateSpans.map(({ expression, literal }) => {
    const isTable = tables.has(lastNameOf(expression) ?? "");
    return `${isTable ? TABLE_IN_SQL : "?"}${literal.text}`;
  });
  return `${node.head.text}${pieces.join("")}`;
}

function doesWriteARow(file: ts.SourceFile): boolean {
  const tables = namesHolding(file, TABLE);
  const writers = namesHolding(file, WRITER);
  const isOwnTest = file.fileName.startsWith("test/weather/");
  const isInsert = (node: ts.Node): boolean => {
    if (!ts.isCallExpression(node)) {
      return TEXT_INSERT.test(sqlOf(node, tables) ?? "");
    }
    const called = lastNameOf(node.expression) ?? "";
    const [given] = node.arguments;
    return (
      (/insert/iu.test(called) &&
        given !== undefined &&
        tables.has(lastNameOf(given) ?? "")) ||
      (writers.has(called) && !isOwnTest)
    );
  };
  return pickNodes(file, (node) => isInsert(node) || undefined).length > 0;
}

function writersIn(tree: SourceTree): string[] {
  const files = [TABLE, TABLE_IN_SQL, WRITER].flatMap((name) =>
    tree.naming(name),
  );
  return [...new Set(files)]
    .filter((file) => doesWriteARow(file))
    .map((file) => file.fileName)
    .toSorted((a, b) => a.localeCompare(b));
}

const PLANTED = "e2e/feed/planted.spec.ts";

describe("rows in the shared weather cache", () => {
  const tests = treeOf("{test,e2e,acceptance}/**/*.{ts,tsx}");

  it("are inserted by the builder alone", () => {
    // This file holds the planted inserts below.
    const writers = writersIn(tests).filter(
      (file) => !file.endsWith("/weather-rows.node.test.ts"),
    );
    // Both ways: an insert that is new, and a reason nothing needs.
    expect(
      writers,
      "seed it with insertObservation (test/weather-rows.ts)",
    ).toStrictEqual(Object.keys(ALLOWED));
  });

  it("reads the e2e specs and the acceptance specs too", () => {
    const folders = tests.paths.map((file) => file.split("/", 1)[0]);
    expect(new Set(folders)).toStrictEqual(
      new Set(["test", "e2e", "acceptance"]),
    );
  });

  it.each([
    "await db.insert(weatherObservations).values(row);",
    "await db\n  .insert(\n    weatherObservations,\n  )\n  .values(row);",
    "db.insert(schema.weatherObservations).values(row)",
    "await insertInChunks(weatherObservations, rows);",
    'db.prepare("INSERT INTO weather_observations (id) VALUES (?)")',
    "db.prepare('INSERT OR IGNORE INTO \"weather_observations\" (id) VALUES (?)')",
    "await upsertRealObservation(key, reading);",
    'import { weatherObservations as hours } from "../../src/db/schema-weather";\nawait db.insert(hours).values(row);',
    "const { weatherObservations: hours } = schema;\nawait db.insert(hours).values(row);",
    "const table = weatherObservations;\nawait db.insert(table).values(row);",
    "await db.run(sql`insert into ${weatherObservations} (id) values (${id})`);",
    'import { upsertRealObservation as put } from "../../src/modules/weather/store";\nawait put(key, reading);',
  ])("finds %j", (source) => {
    expect(writersIn(new SourceTree({ [PLANTED]: source }))).toEqual([PLANTED]);
  });

  it.each([
    "await insertObservation(weather, row);",
    "await db.insert(weatherForecasts).values(row);",
    "await db.delete(weatherObservations);",
    "// db.insert(weatherObservations)",
    'const note = "db.insert(weatherObservations)";',
    "await db.run(sql`insert into ${forecasts} select id from ${weatherObservations}`);",
  ])("leaves %j", (source) => {
    expect(writersIn(new SourceTree({ [PLANTED]: source }))).toEqual([]);
  });

  it("leaves the writer to its own module's tests", () => {
    const source = "await upsertRealObservation(key, reading);";
    expect(
      writersIn(new SourceTree({ "test/weather/attach.test.ts": source })),
    ).toEqual([]);
  });
});
