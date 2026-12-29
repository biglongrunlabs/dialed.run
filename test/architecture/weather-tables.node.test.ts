/**
 * **Only `modules/weather` touches `dialed-weather`** (docs/architecture.md,
 * design 173).
 *
 * Feed's conditions and the account purge each read or deleted weather
 * tables themselves, and dependency-cruiser could not see it: importing
 * `db/schema-weather` and calling `weatherDb()` are both allowed imports
 * for any module. So this holds the rule: no other file takes anything
 * from the schema, or takes `weatherDb` from `src/env`, under any name.
 * Other modules ask weather's `index.ts`.
 *
 * `src/env` and the D1 session module are where the handle is made, and
 * the schema's own folder is where the tables are declared.
 */
import { describe, expect, it } from "vitest";

import { appTree, SourceTree, takenBy } from "./source-tree";

const ALLOWED_PREFIXES = ["src/modules/weather/", "src/env/", "src/db/"];
const ALLOWED = new Set(["src/lib/sql/d1-session.ts"]);

const SCHEMA = "src/db/schema-weather";
const HANDLE = "weatherDb";
const HANDLE_HOMES = new Set(["src/env", "src/env/d1"]);

function isAllowed(path: string): boolean {
  return (
    ALLOWED.has(path) ||
    ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

/**
Each file that takes the weather schema or its handle, allowed or not.
*/
function touchers(tree: SourceTree): string[] {
  const takesSchema = tree
    .naming("schema-weather")
    .filter((file) => takenBy(file).some(({ from }) => from === SCHEMA));
  // `*`: the whole of `src/env`, in a file that also says `weatherDb`.
  const takesHandle = tree
    .naming(HANDLE)
    .filter((file) =>
      takenBy(file).some(
        ({ from, name }) =>
          HANDLE_HOMES.has(from) && (name === HANDLE || name === "*"),
      ),
    );
  return [
    ...new Set([...takesSchema, ...takesHandle].map((file) => file.fileName)),
  ];
}

function offendersIn(tree: SourceTree): string[] {
  return touchers(tree).filter((path) => !isAllowed(path));
}

describe("dialed-weather", () => {
  const app = appTree();

  it("is touched by the weather module alone", () => {
    // The scan sees the module's own reads, so an empty answer is not an
    // empty scan.
    expect(touchers(app).length).toBeGreaterThan(3);
    expect(offendersIn(app)).toEqual([]);
  });

  it.each([
    [
      "an import of a table",
      'import { manualConditions } from "../../db/schema-weather";',
    ],
    [
      "an import split over lines, under the path alias",
      'import {\n  manualConditions as manual,\n} from "@/db/schema-weather";',
    ],
    ["the whole schema", 'import * as w from "../../db/schema-weather";'],
    ["a re-export", 'export { cities } from "../../db/schema-weather";'],
    [
      "an import made when it is called",
      'const w = await import("../../db/schema-weather");',
    ],
    [
      "the handle",
      'import { weatherDb } from "../../env";\nconst db = weatherDb();',
    ],
    [
      "the handle, renamed",
      'import { coreDb, weatherDb as other } from "../../env";\nconst db = other();',
    ],
    [
      "the handle, off the whole of env",
      'import * as env from "../../env";\nconst db = env.weatherDb();',
    ],
  ])("sees a module reaching around the door by %s", (_how, source) => {
    const path = "src/modules/feed/reads.ts";
    expect(offendersIn(new SourceTree({ [path]: source }))).toEqual([path]);
  });

  it.each([
    ["the door", 'import { observationsAtCells } from "../weather";'],
    [
      "a comment and a string",
      '// import { cities } from "../../db/schema-weather";\nconst at = "db/schema-weather";',
    ],
    [
      "another thing of the same name",
      'const checks = { weatherDb: "failed" };\nchecks.weatherDb = "ok";',
    ],
  ])("leaves %s alone", (_what, source) => {
    const tree = new SourceTree({ "src/modules/feed/reads.ts": source });
    expect(offendersIn(tree)).toEqual([]);
  });

  it("allows only the module, the env and the schema", () => {
    expect(isAllowed("src/modules/weather/store.ts")).toBe(true);
    expect(isAllowed("src/env/d1.ts")).toBe(true);
    expect(isAllowed("src/lib/sql/d1-session.ts")).toBe(true);
    expect(isAllowed("src/modules/feed/conditions/conditions.ts")).toBe(false);
    expect(isAllowed("src/modules/account/purge/purge.ts")).toBe(false);
  });
});
