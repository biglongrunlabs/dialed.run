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
 * It reads names, so a table imported under another name, or inserted by a
 * helper that is not called an insert, passes.
 */
import path from "node:path";

import { describe, expect, it } from "vitest";

import { withoutComments } from "./source-text";

const SOURCES: Record<string, string> = import.meta.glob(
  "../../{test,e2e,acceptance}/**/*.{ts,tsx}",
  { query: "?raw", import: "default", eager: true },
);

const TABLE_INSERT = /insert\w*\(\s*(?:\w+\.)?weatherObservations\b/iu;
const TEXT_INSERT =
  /insert\s+(?:or\s+\w+\s+)?into\s+[\\"'`]*weather_observations\b/iu;
const WRITER = /\bupsertRealObservation\(/u;

/**
The builder, and each file with a reason to write a row without it.
*/
const ALLOWED: Readonly<Record<string, string>> = {
  "test/weather-rows.ts": "the builder itself",
  "test/weather/store.test.ts":
    "sends the migrated table a row it must refuse, past drizzle's schema",
};

/**
The repo-relative path of a glob key, which Vite writes from this folder.
*/
function fileOf(key: string): string {
  return path.join("test/architecture", key);
}

function doesWriteARow(file: string, source: string): boolean {
  const code = withoutComments(source);
  return (
    TABLE_INSERT.test(code) ||
    TEXT_INSERT.test(code) ||
    (WRITER.test(code) && !file.startsWith("test/weather/"))
  );
}

describe("rows in the shared weather cache", () => {
  it("are inserted by the builder alone", () => {
    const writers = Object.entries(SOURCES)
      .map(([key, source]) => [fileOf(key), source] as const)
      // This file holds the planted inserts below.
      .filter(([file]) => !file.endsWith("/weather-rows.node.test.ts"))
      .filter(([file, source]) => doesWriteARow(file, source))
      .map(([file]) => file);
    // Both ways: an insert that is new, and a reason nothing needs.
    expect(
      writers.toSorted((a, b) => a.localeCompare(b)),
      "seed it with insertObservation (test/weather-rows.ts)",
    ).toStrictEqual(Object.keys(ALLOWED));
  });

  it("reads the e2e specs and the acceptance specs too", () => {
    const folders = Object.keys(SOURCES).map(
      (key) => fileOf(key).split("/", 1)[0],
    );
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
  ])("finds %j", (source) => {
    expect(doesWriteARow("e2e/feed/planted.spec.ts", source)).toBe(true);
  });

  it.each([
    "await insertObservation(weather, row);",
    "await db.insert(weatherForecasts).values(row);",
    "await db.delete(weatherObservations);",
    "// db.insert(weatherObservations)",
  ])("leaves %j", (source) => {
    expect(doesWriteARow("e2e/feed/planted.spec.ts", source)).toBe(false);
  });

  it("leaves the writer to its own module's tests", () => {
    const source = "await upsertRealObservation(key, reading);";
    expect(doesWriteARow("test/weather/attach.test.ts", source)).toBe(false);
  });
});
