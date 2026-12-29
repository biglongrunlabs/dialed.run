/**
 * **Every write of an entry's audience or verdict writes the copy too**
 * (D-175, design 189).
 *
 * The conditions consensus finds its entries through `run_conditions`,
 * whose band index holds only shared entries (`entry_shared`) and whose
 * judged feels-like depends on the verdict. Feed writes that half in the
 * batch that writes the entry (`entryHalfStatement`). A new statement that
 * sets `audience` or `verdict` without it would leave the copy stale: a
 * stale "not shared" quietly drops a shared kit from the consensus, and
 * nothing on screen says so. The audience is still checked live, so the
 * other direction is safe, but the verdict moves the run's band.
 *
 * So the function that writes one calls `entryHalfStatement` as often as
 * it writes one. A write is:
 *
 * - an insert into `outfitEntries`: a new row always has both;
 * - an update that sets either column, or whose columns can't be read
 *   where it is written (a row built elsewhere, a spread).
 *
 * A write in SQL text is refused, since nothing here reads its columns.
 * Moderation writes (`moderationStatus`) are not counted; the consensus
 * reads moderation live.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { appTree, isNameOf, SourceTree, takenBy } from "./source-tree";

const ENTRIES = { from: "src/db/schema-core", name: "outfitEntries" };
const COPIED = new Set(["audience", "verdict"]);
const HALF = "entryHalfStatement";

/**
`\u{60}` is a backtick. A bare one in a regex makes TypeScript's quick import
scan read the rest of this file as template text, and the gate's import
tracing then gives up on it (guardrails #481).
*/
const SQL_WRITE =
  /\b(?:update|into)\s+(?:\$\{\s*(?:\w+\.)?outfitEntries\s*\}|[\u{60}"\\]*outfit_entries\b)/iu;

/**
The method a call calls (`update` in `db.update(t)`), or undefined.
*/
function methodOf(call: ts.CallExpression): string | undefined {
  return ts.isPropertyAccessExpression(call.expression)
    ? call.expression.name.text
    : undefined;
}

/**
What `.set(…)` is given in the chain an update starts.
*/
function rowSetBy(update: ts.CallExpression): ts.Expression | undefined {
  let at: ts.CallExpression = update;
  while (
    ts.isPropertyAccessExpression(at.parent) &&
    ts.isCallExpression(at.parent.parent)
  ) {
    at = at.parent.parent;
    if (methodOf(at) === "set") return at.arguments[0];
  }
  return undefined;
}

/**
Whether a member of a row sets a copied column, or can't be read.
*/
function isCopiedMember({ name }: ts.ObjectLiteralElementLike): boolean {
  return (
    name === undefined ||
    ts.isComputedPropertyName(name) ||
    COPIED.has(name.text)
  );
}

function doesMoveTheCopy(write: ts.CallExpression): boolean {
  if (methodOf(write) === "insert") return true;
  const row = rowSetBy(write);
  return (
    row === undefined ||
    !ts.isObjectLiteralExpression(row) ||
    row.properties.some((member) => isCopiedMember(member))
  );
}

/**
The function or declaration at the top of the file that holds `node`.
*/
function holderOf(node: ts.Node): ts.Node {
  return ts.isSourceFile(node.parent) ? node : holderOf(node.parent);
}

function nameOfHolder(holder: ts.Node): string {
  if (ts.isFunctionDeclaration(holder)) return holder.name?.text ?? "default";
  return ts.isVariableStatement(holder)
    ? holder.declarationList.declarations
        .map((declaration) => declaration.name.getText())
        .join(", ")
    : "top level";
}

interface Written {
  readonly at: string;
  readonly writes: number;
  readonly halves: number;
}

/**
Each declaration that writes the audience or the verdict, with how often,
and how often it calls for the copy's half.
*/
function copiedWritesIn(tree: SourceTree): Written[] {
  return tree.naming(ENTRIES.name).flatMap((file) => {
    const taken = takenBy(file);
    const holders = pickNodes(file, (node) =>
      ts.isCallExpression(node) &&
      ["insert", "update"].includes(methodOf(node) ?? "") &&
      node.arguments[0] !== undefined &&
      isNameOf(node.arguments[0], taken, ENTRIES) &&
      doesMoveTheCopy(node)
        ? holderOf(node)
        : undefined,
    );
    return [...new Set(holders)].map((holder) => ({
      at: `${file.fileName} ${nameOfHolder(holder)}`,
      writes: holders.filter((other) => other === holder).length,
      halves: pickNodes(file, (node) =>
        ts.isCallExpression(node) &&
        holderOf(node) === holder &&
        taken.some(
          ({ name, local }) =>
            name === HALF && local === node.expression.getText(),
        )
          ? node
          : undefined,
      ).length,
    }));
  });
}

/**
Each string or template that writes the table in SQL text, by its file.
*/
function textWritesIn(tree: SourceTree): string[] {
  const files = new Set([
    ...tree.naming(ENTRIES.name),
    ...tree.naming("outfit_entries"),
  ]);
  return [...files].flatMap((file) =>
    pickNodes(file, (node) =>
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      SQL_WRITE.test(node.getText())
        ? file.fileName
        : undefined,
    ),
  );
}

describe("writes of an entry's audience or verdict", () => {
  const app = appTree();
  const writers = [
    // Who sees a kit, chosen with its pieces.
    { home: "src/modules/feed/attach/pieces.ts", names: ["changePieces"] },
    {
      home: "src/modules/feed/entries/entries.ts",
      names: ["attachKit", "submitVerdict", "judgeKit"],
    },
  ];

  it("are where the copy's writer is, and no further afield", () => {
    // The scan reaches the files that write them, so an empty answer
    // elsewhere is not an empty scan. A mutation run of one hides it.
    // A new writer joins this list in the PR that adds it, beside its
    // `entryHalfStatement`.
    const listed = writers
      .filter(({ home }) => app.paths.includes(home))
      .flatMap(({ home, names }) => names.map((name) => `${home} ${name}`));
    expect(new Set(copiedWritesIn(app).map(({ at }) => at))).toStrictEqual(
      new Set(listed),
    );
  });

  it("each write the copy's entry half beside them", () => {
    const wrong = copiedWritesIn(app).filter(
      ({ writes, halves }) => writes !== halves,
    );
    expect(wrong).toStrictEqual([]);
  });

  it("are never written in SQL text", () => {
    expect(textWritesIn(app)).toStrictEqual([]);
  });
});

/**
A file of feed's holding one function that does `body`.
*/
function feedFile(body: string, table = "outfitEntries"): SourceTree {
  return new SourceTree({
    "src/modules/feed/probe.ts": `
      import { ${table} } from "../../db/schema-core";
      import { entryHalfStatement } from "./conditions";
      export function save(db: Db, row: Row, verdict: number) { ${body} }
    `,
  });
}

describe("the check for the copy's half", () => {
  it.each([
    ["a column by name", "db.update(outfitEntries).set({ verdict: 1 })"],
    [
      "a column by shorthand, last in the row",
      "db.update(outfitEntries).set({ verdict }).where(x)",
    ],
    ["a row built elsewhere", "db.update(outfitEntries).set(row).where(x)"],
    [
      "a spread",
      'db.update(outfitEntries).set({ moderationStatus: "ok", ...row }).where(x)',
    ],
    ["an insert", "db.insert(outfitEntries).values(row)"],
    [
      "a comment that names the half",
      "// entryHalfStatement(db, id) goes here\ndb.update(outfitEntries).set({ verdict: 1 })",
    ],
  ])("refuses a write with no half: %s", (_how, body) => {
    expect(copiedWritesIn(feedFile(body))).toStrictEqual([
      { at: "src/modules/feed/probe.ts save", writes: 1, halves: 0 },
    ]);
  });

  it("sees the table under another name", () => {
    const renamed = feedFile(
      "db.update(entries).set({ verdict: 1 })",
      "outfitEntries as entries",
    );
    expect(copiedWritesIn(renamed)).toHaveLength(1);
  });

  it("counts a half only for the function that calls it", () => {
    const tree = feedFile(`
      db.update(outfitEntries).set({ verdict }); }
      export function other(db: Db) { entryHalfStatement(db, "id");
    `);
    expect(copiedWritesIn(tree)).toStrictEqual([
      { at: "src/modules/feed/probe.ts save", writes: 1, halves: 0 },
    ]);
  });

  it("passes a write with its half beside it", () => {
    const tree = feedFile(
      'db.batch([db.update(outfitEntries).set({ verdict }), entryHalfStatement(db, "id")])',
    );
    expect(copiedWritesIn(tree)).toStrictEqual([
      { at: "src/modules/feed/probe.ts save", writes: 1, halves: 1 },
    ]);
  });

  it("does not count a moderation write", () => {
    const tree = feedFile(
      'db.update(outfitEntries).set({ moderationStatus: "removed" }).where(eq(outfitEntries.verdict, 1))',
    );
    expect(copiedWritesIn(tree)).toStrictEqual([]);
  });

  it.each([
    "db.run(sql`update ${outfitEntries} set verdict = 1`)",
    'db.run("INSERT INTO outfit_entries (id) VALUES (1)")',
    'db.run("UPDATE `outfit_entries` SET verdict = 1")',
  ])("refuses SQL text: %s", (body) => {
    expect(textWritesIn(feedFile(body))).toHaveLength(1);
  });

  it("reads past SQL text that only selects", () => {
    const tree = feedFile("db.run(sql`select 1 from ${outfitEntries}`)");
    expect(textWritesIn(tree)).toStrictEqual([]);
  });
});
