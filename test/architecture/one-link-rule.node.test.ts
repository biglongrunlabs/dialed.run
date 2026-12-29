import { describe, expect, it } from "vitest";

import { appTree, SourceTree, wordsIn } from "./source-tree";

/**
 * **One rule decides whether a product link shows** (design 163).
 *
 * The denylist is `safety`'s: `deniedLinksOf` is the only read of it and
 * of where links landed (R-176, design 171), and every surface that shows
 * a link asks closet's `allowedLinksOf`. A
 * second module reading `domain_denylist` is a second copy of the rule —
 * /kit had one — and the two can disagree, which is a denied link shown on
 * the open web while the save path still refuses it.
 *
 * The schema declares the tables, so it is allowed; nothing else outside
 * `modules/safety` may name them in code. A landing read elsewhere would
 * be the same second rule: a redirect that one surface hides and another
 * shows.
 */
const OWNER = "src/modules/safety/";
const SCHEMA = "src/db/";

const NAMES = ["domainDenylist", "domain_denylist"];
const LANDINGS = ["linkLandings", "link_landings"];

const DENYLIST = new RegExp(
  String.raw`\b(?:${[...NAMES, ...LANDINGS].join("|")})\b`,
  "u",
);

/**
Each file that names one of the tables in code, or in a query's text.
*/
function readersIn(tree: SourceTree): string[] {
  const files = [...NAMES, ...LANDINGS].flatMap((name) => tree.naming(name));
  return [...new Set(files)]
    .filter((file) => wordsIn(file).some((word) => DENYLIST.test(word)))
    .map((file) => file.fileName);
}

function offendersIn(tree: SourceTree): string[] {
  return readersIn(tree).filter(
    (path) => !path.startsWith(OWNER) && !path.startsWith(SCHEMA),
  );
}

describe("the denylist and its landings", () => {
  const app = appTree();

  it("are read only by modules/safety", () => {
    // The scan sees safety's own reads, so an empty answer is not an
    // empty scan.
    expect(
      readersIn(app).filter((path) => path.startsWith(OWNER)).length,
    ).toBeGreaterThan(0);
    expect(offendersIn(app)).toEqual([]);
  });

  it.each([
    ["the table", "await db.select().from(domainDenylist);"],
    [
      "the table, renamed",
      'import { linkLandings as seen } from "../../db/schema-core";',
    ],
    ["the table, off the whole schema", "db.select().from(core.linkLandings);"],
    [
      "a query's text",
      'await db.prepare("SELECT domain FROM domain_denylist").all();',
    ],
    [
      "a template's text",
      "const q = sql`exists (select 1 from link_landings where ${mine})`;",
    ],
    [
      "a template's hole",
      "const q = sql`${host} in (select ${domainDenylist.domain})`;",
    ],
  ])("sees another module reading by %s", (_how, source) => {
    const path = "src/modules/closet/links.ts";
    expect(offendersIn(new SourceTree({ [path]: source }))).toEqual([path]);
  });

  it.each([
    ["the owner's own answer", "const denied = await deniedLinksOf(db, urls);"],
    ["a comment", "// domain_denylist is safety's\nconst a = 1;"],
    ["a longer name", "const domainDenylistNote = 1;"],
  ])("leaves %s alone", (_what, source) => {
    const tree = new SourceTree({ "src/modules/closet/links.ts": source });
    expect(offendersIn(tree)).toEqual([]);
  });
});
