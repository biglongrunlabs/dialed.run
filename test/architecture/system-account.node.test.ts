import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { doesAsk, readCode } from "./server-functions";
import {
  appTree,
  membersReadAt,
  namesHolding,
  SourceTree,
  takenBy,
  wordsIn,
} from "./source-tree";

/**
 * **The smoke account is invisible to runners by construction** (design
 * 193, #533; owner, 2026-11-09).
 *
 * Two floors hide it: `runnerInStanding` (search, H, the open web) and
 * the entry rules' author clause in `safety/rules/visibility.ts`
 * (`publiclyVisibleEntry`, `worldVisibleEntry`, `entryVisibleTo`). A third
 * gate, `confirmedUserId`, refuses its writes that other runners see.
 * This file keeps a new surface from going round them:
 *
 * 1. **The mark is read only by the gates and written by nothing.** No app
 *    code may set it; the owner sets it with one `wrangler d1 execute`
 *    (docs/deployment.md §9).
 * 2. **Default-deny over the tables that can show one runner to another**
 *    (`userProfiles`, `outfitEntries`, `follows`, `reactions`): every
 *    production file that takes one from the schema, by any import, has a
 *    row below saying why it can't show the account. A new file fails until
 *    someone decides, and a `floor` row must actually call a floor.
 */

/**
 * Why a file that reads runner tables can't show the smoke account:
 *
 * - `floor`: it reads through one of the floors (checked below).
 * - `own`: it reads or writes only the signed-in runner's own rows.
 * - `actor`: it names another runner only as the one who did something
 *   `verifiedUserId` gated (a follow, a Useful), which a system account is
 *   refused.
 * - `operator`: only an operator sees what it reads (the Desk, the digest).
 * - `machinery`: it shows nobody anything: a writer, a purge, an upkeep
 *   cron, or a query skeleton whose callers add the floor.
 */
type Reason = "floor" | "own" | "actor" | "operator" | "machinery";

const READERS: Readonly<Record<string, Reason>> = {
  "src/modules/account/access/accounts.ts": "operator",
  // The deletion link's own account, to the holder of its token, and to
  // the Desk (round 64).
  "src/modules/account/data/deletion-link.ts": "own",
  "src/modules/account/export-build/export.ts": "own",
  "src/modules/account/handles/handle-rescreen.ts": "machinery",
  "src/modules/account/handles/handle-review.ts": "operator",
  "src/modules/account/access/invites.ts": "operator",
  "src/modules/account/purge/purge.ts": "machinery",
  "src/modules/account/theme.ts": "own",
  "src/modules/account/handles/username.ts": "own",
  // The read API's pieces: the token holder's own closet, and their own
  // kits' audience through the entry rules.
  "src/modules/api/pieces.ts": "own",
  // The read API's runs: the token holder's own runs and kits, and
  // their kits' audience through the entry rules.
  "src/modules/api/runs.ts": "own",
  // The token gate reads its own holder's ban, and shows it to nobody.
  "src/modules/auth/api-tokens/holder.ts": "own",
  "src/modules/auth/d1-bookmark.ts": "own",
  "src/modules/auth/system-account.ts": "own",
  "src/modules/call/request/history.ts": "own",
  "src/modules/call/request/runner.ts": "own",
  // `/out` (#1680): the kit check reads through the entry rules.
  "src/modules/closet/out/out.ts": "floor",
  "src/modules/closet/service.ts": "own",
  "src/modules/feed/attach/attach-context.ts": "own",
  "src/modules/feed/attach/backlog.ts": "own",
  "src/modules/feed/attach/pieces.ts": "own",
  "src/modules/feed/attach/prefill.ts": "own",
  "src/modules/feed/entries/band-runs.ts": "own",
  "src/modules/feed/entries/band-signals.ts": "own",
  "src/modules/feed/consensus/consensus.ts": "floor",
  "src/modules/feed/conditions/entries-query.ts": "machinery",
  // Keeps a deleted photo's upload key, naming its owner (design 321).
  "src/modules/ops/create-keys/create-keys.ts": "machinery",
  "src/modules/feed/entries/entries.ts": "floor",
  "src/modules/feed/following/feed.ts": "floor",
  "src/modules/feed/following/follow-notices.ts": "actor",
  "src/modules/feed/following/follows.ts": "actor",
  "src/modules/feed/consensus/garment-bands.ts": "own",
  "src/modules/feed/consensus/home.ts": "own",
  "src/modules/feed/moderation/moderation.ts": "operator",
  "src/modules/feed/conditions/own-history.ts": "own",
  "src/modules/feed/entries/photos.ts": "floor",
  "src/modules/feed/following/profiles.ts": "floor",
  "src/modules/feed/public-web/public-kit.ts": "floor",
  "src/modules/feed/public-web/public-profile.ts": "floor",
  "src/modules/feed/entries/reactions.ts": "floor",
  "src/modules/feed/entries/retract.ts": "own",
  "src/modules/feed/conditions/run-conditions-entry.ts": "machinery",
  "src/modules/feed/conditions/runner-visibility.ts": "floor",
  "src/modules/feed/following/search.ts": "floor",
  "src/modules/feed/entries/share-default.ts": "own",
  "src/modules/feed/conditions/units.ts": "own",
  "src/modules/notifications/service.ts": "actor",
  "src/modules/notifications/viewer-zone.ts": "own",
  "src/modules/onboarding/aggregate-prefs.ts": "own",
  "src/modules/onboarding/held-write.ts": "own",
  "src/modules/onboarding/privacy-review.ts": "own",
  "src/modules/onboarding/profile.ts": "own",
  "src/modules/onboarding/public-profile.ts": "own",
  "src/modules/onboarding/starter-list.ts": "own",
  "src/modules/onboarding/time-zone.ts": "machinery",
  "src/modules/ops/desk/desk.ts": "operator",
  "src/modules/ops/desk/gave-up.ts": "operator",
  "src/modules/ops/desk/owner-handles.ts": "operator",
  // Whether the kit a clean-up is for is still there.
  "src/modules/ops/outbox/storage-handlers.ts": "machinery",
  // Whether an owed email still holds, about the runner it goes to: it
  // shows nobody anything (#1334).
  "src/modules/ops/owed-email/still-true.ts": "machinery",
  "src/modules/ops/public-web/public-photos.ts": "floor",
  "src/modules/products/correction-queue.ts": "operator",
  "src/modules/runs/awaiting/awaiting-verdict.ts": "own",
  "src/modules/runs/service.ts": "own",
  "src/modules/safety/runners/bans.ts": "operator",
  // The blocker's own list, of runners they found to block.
  "src/modules/safety/reports/blocks.ts": "own",
  // The breaker's count names no runner: it counts distinct uploaders.
  "src/modules/safety/limits/breakers.ts": "machinery",
  "src/modules/safety/takedowns/copyright-holds.ts": "operator",
  "src/modules/safety/review/desk-kit.ts": "operator",
  // The Desk's list of denied domains names who added each (#1166).
  "src/modules/safety/rules/denylist.ts": "operator",
  "src/modules/safety/review/held-photos.ts": "own",
  "src/modules/safety/rules/kit-cache-tags.ts": "machinery",
  // A notice tells a runner about their own kit, or a reporter about
  // their own report.
  "src/modules/safety/notices/notices.ts": "own",
  "src/modules/safety/review/other-photos.ts": "operator",
  "src/modules/safety/review/photo-matches.ts": "operator",
  "src/modules/safety/takedowns/quarantine.ts": "operator",
  // Answers whether a report may name a subject, and shows nothing.
  "src/modules/safety/reports/reportable.ts": "machinery",
  // Writes the owner's own record of their delete, and shows nothing.
  "src/modules/safety/review/withdrawn.ts": "own",
  "src/modules/safety/review/removed-fingerprints.ts": "operator",
  "src/modules/safety/reports/reports.ts": "machinery",
  "src/modules/safety/review/review-audit.ts": "operator",
  "src/modules/safety/review/review.ts": "operator",
  "src/modules/safety/runners/runners.ts": "operator",
  "src/modules/safety/takedowns/takedown-requests.ts": "operator",
  "src/modules/safety/rules/runner-standing.ts": "floor",
  "src/modules/safety/rules/visibility.ts": "floor",
};

const RUNNER_TABLES = new Set([
  "userProfiles",
  "outfitEntries",
  "follows",
  "reactions",
]);

const CORE_SCHEMA = "src/db/schema-core";

/**
 * Each file outside `src/db` that takes a runner table from the core
 * schema: by name, under another name, handed on, or with the whole schema
 * (`import *`, `export *`, `import(…)`).
 */
function readersIn(tree: SourceTree): ts.SourceFile[] {
  return tree
    .naming("schema-core")
    .filter(({ fileName }) => !fileName.startsWith("src/db/"))
    .filter((file) =>
      takenBy(file).some(
        ({ from, name }) =>
          from === CORE_SCHEMA && (name === "*" || RUNNER_TABLES.has(name)),
      ),
    );
}

const FLOORS = [
  "runnerInStanding",
  "runnerVisibleToViewer",
  "runnersVisibleTo",
  "publiclyVisibleEntry",
  "worldVisibleEntry",
  "entryVisibleTo",
];

/**
Whether a file calls a floor, or is where one is written.
*/
function doesReadThroughAFloor(file: ts.SourceFile): boolean {
  const code = readCode(file, file);
  const declared = new Set(
    file.statements
      .filter((statement) => ts.isFunctionDeclaration(statement))
      .map(({ name }) => name?.text),
  );
  return FLOORS.some((floor) => doesAsk(code, floor) || declared.has(floor));
}

const MARK = /\b(?:systemAccount|system_account)\b/u;

/**
Each word of a file's code that names the mark.
*/
function mentionsIn(file: ts.SourceFile): string[] {
  return wordsIn(file).filter((word) => MARK.test(word));
}

/**
Each place a file names the mark.
*/
function namingTheMark(tree: SourceTree): string[] {
  const files = new Set([
    ...tree.naming("systemAccount"),
    ...tree.naming("system_account"),
  ]);
  return [...files]
    .filter((file) => mentionsIn(file).length > 0)
    .map(({ fileName }) => fileName)
    .toSorted((a, b) => a.localeCompare(b));
}

/**
Each read of the mark as a column: `userProfiles.systemAccount`.
*/
function columnReadsIn(file: ts.SourceFile): string[] {
  const tables = namesHolding(file, "userProfiles");
  return pickNodes(file, (node) =>
    ts.isPropertyAccessExpression(node)
      ? membersReadAt(node).find(
          ({ name, of }) =>
            name === "systemAccount" && of !== undefined && tables.has(of),
        )?.name
      : undefined,
  );
}

/**
Where the column is declared, the one reader allowed to write its name as a key.
*/
const SCHEMA = `${CORE_SCHEMA}.ts`;

/**
Where the mark may be named: its column, the two floors and the write gate.
*/
const MARK_READERS = [
  SCHEMA,
  "src/modules/auth/system-account.ts",
  "src/modules/safety/rules/runner-standing.ts",
  "src/modules/safety/rules/visibility.ts",
];

describe("the system-account mark", () => {
  const app = appTree();

  it("is named only by its column, the two floors and the write gate", () => {
    expect(namingTheMark(app)).toStrictEqual(MARK_READERS);
  });

  it("is read there as a column and never set", () => {
    // `systemAccount:` is how drizzle names a column in `.set({…})` and
    // `.values({…})`, so outside the schema every mention must be a read
    // of the column.
    const gates = MARK_READERS.filter((at) => at !== SCHEMA);
    for (const at of gates) {
      const file = app.file(at);
      expect(file, `${at} is not there`).toBeDefined();
      if (file === undefined) continue;
      expect(columnReadsIn(file).length, at).toBeGreaterThan(0);
      expect(mentionsIn(file), at).toStrictEqual(columnReadsIn(file));
    }
  });
});

describe("every reader of a runner table", () => {
  const readers = readersIn(appTree());

  it("finds the readers it classifies", () => {
    // An empty scan would pass everything below.
    expect(readers.map(({ fileName }) => fileName)).toContain(
      "src/modules/feed/following/search.ts",
    );
  });

  it("says why it can't show a system account", () => {
    const unclassified = readers
      .map(({ fileName }) => fileName)
      .filter((path) => READERS[path] === undefined);
    expect(unclassified).toStrictEqual([]);
  });

  it("has no row for a file that no longer reads one", () => {
    const reading = new Set(readers.map(({ fileName }) => fileName));
    const stale = Object.keys(READERS).filter((path) => !reading.has(path));
    expect(stale).toStrictEqual([]);
  });

  it("reads through a floor wherever its row says it does", () => {
    const skipping = readers
      .filter(
        (file) =>
          READERS[file.fileName] === "floor" && !doesReadThroughAFloor(file),
      )
      .map(({ fileName }) => fileName);
    expect(skipping).toStrictEqual([]);
  });
});

describe("the system-account check", () => {
  const AT = "src/modules/feed/probe.ts";
  const fileOf = (source: string): ts.SourceFile => {
    const file = new SourceTree({ [AT]: source }).file(AT);
    if (file === undefined) throw new Error("no file");
    return file;
  };

  it.each([
    ["by name", 'import { userProfiles } from "../../db/schema-core";'],
    ["as a type", 'import type { follows } from "../../db/schema-core";'],
    [
      "under another name",
      'import { runs, outfitEntries as kits } from "../../db/schema-core";',
    ],
    ["by the app's own path", 'import { follows } from "@/db/schema-core";'],
    ["whole", 'import * as schema from "../../db/schema-core";'],
    ["on demand", 'const load = () => import("../../db/schema-core");'],
    ["to hand on", 'export { reactions } from "../../db/schema-core";'],
    ["to hand on whole", 'export * from "../../db/schema-core";'],
  ])("counts a file that takes a runner table %s", (_, source) => {
    expect(readersIn(new SourceTree({ [AT]: source }))).toHaveLength(1);
  });

  it.each([
    ["another table", 'import { runs } from "../../db/schema-core";'],
    ["one in a comment", '// import { follows } from "../../db/schema-core";'],
    ["another module's", 'import { follows } from "./schema-core";'],
  ])("leaves out a file that takes %s", (_, source) => {
    expect(readersIn(new SourceTree({ [AT]: source }))).toStrictEqual([]);
  });

  it.each([
    ["called", "db.select().where(entryVisibleTo(viewer));", true],
    [
      "called under another name",
      'import { entryVisibleTo as seen } from "../safety";\nseen(viewer);',
      true,
    ],
    ["called in a query's text", "sql`where ${entryVisibleTo(viewer)}`;", true],
    ["written there", "export function entryVisibleTo(v: Viewer) {}", true],
    ["only imported", 'import { entryVisibleTo } from "../safety";', false],
    ["only in a comment", "// see entryVisibleTo(viewer)", false],
    ["only in a string", 'log("entryVisibleTo(viewer)");', false],
  ])("reads a floor %s", (_, source, expected) => {
    expect(doesReadThroughAFloor(fileOf(source))).toBe(expected);
  });

  it.each([
    ["set by a key", "db.update(userProfiles).set({ systemAccount: true });"],
    ["set by shorthand", "db.update(userProfiles).set({ systemAccount });"],
    ["set by a string", 'set({ ["systemAccount"]: true });'],
    ["set in SQL", "sql`update user_profiles set system_account = 1`;"],
    ["read off another table", "eq(sessions.systemAccount, true);"],
  ])("refuses the mark %s", (_, source) => {
    const file = fileOf(source);
    expect(mentionsIn(file)).not.toStrictEqual(columnReadsIn(file));
  });

  it("passes the mark read as a column, and one in a comment", () => {
    const file = fileOf(
      "// systemAccount is the owner's to set.\neq(userProfiles.systemAccount, false);",
    );
    expect(mentionsIn(file)).toStrictEqual(["systemAccount"]);
    expect(columnReadsIn(file)).toStrictEqual(["systemAccount"]);
  });
});
