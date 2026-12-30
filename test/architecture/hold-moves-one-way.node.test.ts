import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import {
  appTree,
  lastNameOf,
  namesHolding,
  SourceTree,
  treeOf,
  unwrapped,
} from "./source-tree";
import { chainFrom, type Link, methodOf, textWritesIn } from "./table-writes";
import { memberNamesOf, typesOf } from "./type-members";

/**
 * A takedown hold moves one way (D-246). It is `hidden` only when it is
 * made, under a new id, and a counter-notice or court-action stamp, once
 * set, stays. Four Desk actions are held by their own write on that
 * footing: each lands only while the hold is in the state it needs, so a
 * press made on a stale page finds the state gone and changes nothing.
 * That stops being true the day some write puts a hold back, so this
 * reads every write to `copyright_holds` in `src/` and refuses one that
 * could:
 *
 * - an update sets `status` only to a state after `hidden`, written out
 *   (or to the null that fails a batch on purpose, and so never lands);
 * - an update that sets a stamp is held to that stamp being unset, with
 *   nothing else that would do instead;
 * - what an update spreads into its row has a type this can read, and
 *   carries neither;
 * - an insert never updates the row it collides with;
 * - no statement writes the table in SQL text, where none of this is
 *   read.
 */
const HOLDS = "copyrightHolds";

/**
The states a hold moves to, and the batch-failing null: never `hidden`.
*/
const AFTER_HIDDEN = new Set([
  '"restored"',
  '"purging"',
  '"purged"',
  "sql`null`",
]);

/**
The stamps a Desk action sets once.
*/
const STAMPS: ReadonlySet<string> = new Set([
  "counterNoticeAt",
  "courtActionAt",
]);

/**
What a spread may not carry in: the columns the rules above hold.
*/
const HELD_COLUMNS: ReadonlySet<string> = new Set(["status", ...STAMPS]);

/**
Each thing a `where` requires: what an `and(…)` is given, or all of it.
*/
function requiredBy(where: ts.Expression): ts.Expression[] {
  const written = unwrapped(where);
  return ts.isCallExpression(written) &&
    lastNameOf(written.expression) === "and"
    ? written.arguments.flatMap((part) => requiredBy(part))
    : [written];
}

/**
The column of the holds an `isNull(…)` asks about.
*/
function unsetBy(
  asked: ts.Expression,
  holds: ReadonlySet<string>,
): string | undefined {
  if (
    !ts.isCallExpression(asked) ||
    lastNameOf(asked.expression) !== "isNull"
  ) {
    return undefined;
  }
  const [column] = asked.arguments;
  return column !== undefined &&
    ts.isPropertyAccessExpression(column) &&
    holds.has(lastNameOf(column.expression) ?? "")
    ? column.name.text
    : undefined;
}

/**
The stamps a write is held to being unset.
*/
function heldUnset(
  links: readonly Link[],
  holds: ReadonlySet<string>,
): Set<string | undefined> {
  // Drizzle keeps the last one.
  const [where] = links.findLast(({ name }) => name === "where")?.given ?? [];
  const required = where === undefined ? [] : requiredBy(where);
  return new Set(required.map((part) => unsetBy(part, holds)));
}

function isSafeSpread(spread: ts.Expression): boolean {
  if (!ts.isIdentifier(spread)) return false;
  const types = typesOf(spread);
  return (
    types.length > 0 &&
    types.every(
      (type) =>
        memberNamesOf(type)?.every((name) => !HELD_COLUMNS.has(name)) === true,
    )
  );
}

/**
What is wrong with one member of the row an update writes.
*/
function wrongInMember(
  member: ts.ObjectLiteralElementLike,
  unset: ReadonlySet<string | undefined>,
): string[] {
  if (ts.isSpreadAssignment(member)) {
    return isSafeSpread(unwrapped(member.expression))
      ? []
      : [`...${member.expression.getText()} may carry a held column`];
  }
  const { name } = member;
  if (ts.isComputedPropertyName(name)) {
    return [`${name.getText()} may be a held column`];
  }
  if (name.text === "status") {
    const value = ts.isPropertyAssignment(member)
      ? member.initializer.getText()
      : "a variable";
    return AFTER_HIDDEN.has(value) ? [] : [`status set to ${value}`];
  }
  return STAMPS.has(name.text) && !unset.has(name.text)
    ? [`${name.text} set by a write not held to it being unset`]
    : [];
}

function wrongInUpdate(
  links: readonly Link[],
  holds: ReadonlySet<string>,
): string[] {
  const [set, ...later] = links;
  const row =
    set?.name === "set" && set.given[0] !== undefined
      ? unwrapped(set.given[0])
      : undefined;
  if (
    row === undefined ||
    !ts.isObjectLiteralExpression(row) ||
    later.some(({ name }) => name === "set")
  ) {
    return ["an update whose row is not written at it"];
  }
  const unset = heldUnset(links, holds);
  return row.properties.flatMap((member) => wrongInMember(member, unset));
}

interface Write {
  readonly file: ts.SourceFile;
  readonly kind: "insert" | "update";
  readonly wrong: readonly string[];
}

/**
Every write of the holds, under whatever name the table goes by.
*/
function writesIn(tree: SourceTree): Write[] {
  return tree.naming(HOLDS).flatMap((file) => {
    const holds = namesHolding(file, HOLDS);
    return pickNodes(file, (node): Write | undefined => {
      if (!ts.isCallExpression(node)) return undefined;
      const [table] = node.arguments;
      if (table === undefined || !holds.has(lastNameOf(table) ?? "")) {
        return undefined;
      }
      const kind = methodOf(node);
      const links = chainFrom(node);
      if (kind === "update") {
        return { file, kind, wrong: wrongInUpdate(links, holds) };
      }
      if (kind !== "insert") return undefined;
      const isUpsert = links.some(({ name }) => name === "onConflictDoUpdate");
      return {
        file,
        kind,
        wrong: isUpsert
          ? ["an insert that updates the hold it collides with"]
          : [],
      };
    });
  });
}

/**
 * Every way `tree` could put a hold back: see the rules at the top.
 */
function movesBackIn(tree: SourceTree): string[] {
  return [
    ...writesIn(tree).flatMap(({ file, wrong }) =>
      wrong.map((what) => `${file.fileName}: ${what}`),
    ),
    ...textWritesIn(tree, { table: HOLDS, inSql: "copyright_holds" }).map(
      (at) => `${at}: a write in SQL text`,
    ),
  ];
}

const TREE = appTree();

describe("a takedown hold moves one way (D-246)", () => {
  it("reads the writes where the holds are kept", () => {
    // Kept when a mutation run has rewritten it: its writes are still there.
    const home = writesIn(
      treeOf("src/modules/safety/takedowns/copyright-holds.ts", () => true),
    );
    expect(TREE.naming(HOLDS).length).toBeGreaterThan(0);
    expect(home.filter(({ kind }) => kind === "update").length).toBeGreaterThan(
      5,
    );
    expect(home.some(({ kind }) => kind === "insert")).toBe(true);
  });

  it("has no write that returns a hold to hidden or clears a stamp", () => {
    expect(movesBackIn(TREE)).toStrictEqual([]);
  });
});

function movesBack(code: string, table = HOLDS): string[] {
  return movesBackIn(
    new SourceTree({
      "src/a.ts": `import { ${table} } from "./db/schema-core";\n${code}`,
    }),
  ).map((what) => what.replace("src/a.ts: ", ""));
}

const NOT_HELD =
  "courtActionAt set by a write not held to it being unset" as const;

describe("the one-way check", () => {
  it.each([
    [
      "a claim that moves a hold on",
      `db.update(copyrightHolds).set({ status: "purging", settledAt: now }).where(heldForCase(id));`,
    ],
    [
      "the null that fails a batch",
      "db.update(copyrightHolds).set({ status: sql`null` }).where(holds);",
    ],
    [
      "a stamp held to being unset",
      `db.update(copyrightHolds).set({ courtActionAt: now }).where(and(eq(copyrightHolds.id, id), isNull(copyrightHolds.courtActionAt)));`,
    ],
    [
      "a spread typed without a held column",
      `function f(settle: { readonly settledAt: number }) { return db.update(copyrightHolds).set({ status: "restored", ...settle }).where(due); }`,
    ],
    [
      "a spread typed by a name, taken from what holds it",
      `interface Settle { readonly settledAt: number } interface Restore { readonly settle: Settle } function f(restore: Restore) { const { settle } = restore; return db.update(copyrightHolds).set({ status: "restored", ...settle }).where(due); }`,
    ],
    [
      "a spread typed without a held column, under names in quotes",
      `function f({ "settle": given }: { "settle": { "settledAt": number } }) { return db.update(copyrightHolds).set({ ...given }).where(due); }`,
    ],
    [
      "an insert that ignores a collision",
      `db.insert(copyrightHolds).values({ status: "hidden" }).onConflictDoNothing(); db.insert(other).values(row).onConflictDoUpdate(set);`,
    ],
    [
      "a comment that names a way back",
      `// update copyright_holds set status = 'hidden'\nconst x = 1;`,
    ],
  ])("passes %s", (_name, source) => {
    expect(movesBack(source)).toStrictEqual([]);
  });

  it.each([
    [
      "a hold set back to hidden",
      `db.update(copyrightHolds).set({ status: "hidden" }).where(mine);`,
      'status set to "hidden"',
    ],
    [
      "a status from a variable",
      "db.update(copyrightHolds).set({ status: next }).where(mine);",
      "status set to next",
    ],
    [
      "a status by shorthand",
      "db.update(copyrightHolds).set({ status, settledAt }).where(mine);",
      "status set to a variable",
    ],
    [
      "a status by its name in quotes",
      `db.update(copyrightHolds).set({ "status": "hidden" }).where(mine);`,
      'status set to "hidden"',
    ],
    [
      "a column whose name is worked out",
      "db.update(copyrightHolds).set({ [column]: null }).where(mine);",
      "[column] may be a held column",
    ],
    [
      "a stamp cleared",
      "db.update(copyrightHolds).set({ counterNoticeAt: null }).where(eq(copyrightHolds.id, id));",
      "counterNoticeAt set by a write not held to it being unset",
    ],
    [
      "a stamp held to the other stamp",
      "db.update(copyrightHolds).set({ courtActionAt: now }).where(isNull(copyrightHolds.counterNoticeAt));",
      NOT_HELD,
    ],
    [
      "a stamp held to being unset, or to something else",
      "db.update(copyrightHolds).set({ courtActionAt: now }).where(or(isNull(copyrightHolds.courtActionAt), mine));",
      NOT_HELD,
    ],
    [
      "a stamp held to being set",
      "db.update(copyrightHolds).set({ courtActionAt: now }).where(not(isNull(copyrightHolds.courtActionAt)));",
      NOT_HELD,
    ],
    [
      "a spread with no type beside it",
      "db.update(copyrightHolds).set({ ...changes }).where(mine);",
      "...changes may carry a held column",
    ],
    [
      "a spread typed with a held column",
      "function f(changes: { status: string }) { return db.update(copyrightHolds).set({ ...changes }).where(mine); }",
      "...changes may carry a held column",
    ],
    [
      "a spread typed with a held column in quotes",
      `function f(changes: { "status": string }) { return db.update(copyrightHolds).set({ ...changes }).where(mine); }`,
      "...changes may carry a held column",
    ],
    [
      "a spread taken by a name in quotes, typed with a held column",
      `function f({ "next": changes }: { "next": { status: string } }) { return db.update(copyrightHolds).set({ ...changes }).where(mine); }`,
      "...changes may carry a held column",
    ],
    [
      "a spread another function gives a safe type",
      "function f(changes: { settledAt: number }) {} function g(changes: { status: string }) { return db.update(copyrightHolds).set({ ...changes }).where(mine); }",
      "...changes may carry a held column",
    ],
    [
      "a spread of part of a value",
      "db.update(copyrightHolds).set({ ...(isBack && changes) }).where(mine);",
      "...(isBack && changes) may carry a held column",
    ],
    [
      "a row built elsewhere",
      "db.update(copyrightHolds).where(mine).set(row);",
      "an update whose row is not written at it",
    ],
    [
      "a second row set after the first",
      `db.update(copyrightHolds).set({ settledAt: 1 }).set({ status: "hidden" });`,
      "an update whose row is not written at it",
    ],
    [
      "a stamp whose last where drops what held it",
      "db.update(copyrightHolds).set({ courtActionAt: now }).where(isNull(copyrightHolds.courtActionAt)).where(mine);",
      NOT_HELD,
    ],
    [
      "a spread whose safe type is another scope's",
      "const changes: { settledAt: number } = given; function f(changes: { status: string }) { return db.update(copyrightHolds).set({ ...changes }).where(mine); }",
      "...changes may carry a held column",
    ],
    [
      "an insert that updates on a collision",
      "db.insert(copyrightHolds).values(row).onConflictDoUpdate(reset);",
      "an insert that updates the hold it collides with",
    ],
    [
      "an update in SQL text",
      "db.run(sql`update ${copyrightHolds} set status = 'hidden'`);",
      "a write in SQL text",
    ],
    [
      "an upsert in SQL text",
      "db.run(sql`insert or replace into copyright_holds values (1)`);",
      "a write in SQL text",
    ],
    [
      "an update in SQL text, its table in quotes",
      `db.run('update "copyright_holds" set status = 1');`,
      "a write in SQL text",
    ],
  ])("refuses %s", (_name, source, wrong) => {
    expect(movesBack(source)).toStrictEqual([wrong]);
  });

  it("sees the table under another name", () => {
    expect(
      movesBack(
        `db.update(holds).set({ status: "hidden" }).where(mine);`,
        "copyrightHolds as holds",
      ),
    ).toStrictEqual(['status set to "hidden"']);
    expect(
      movesBack(
        `db.update(schema.copyrightHolds).set({ status: "hidden" }).where(mine);`,
      ),
    ).toStrictEqual(['status set to "hidden"']);
  });
});
