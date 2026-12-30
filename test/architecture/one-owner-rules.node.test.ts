/**
 * **A rule with one owner is asked of its owner** (#1582). Each row names
 * what only some files may write in code, and every file that may, with
 * why. A second writer of such a rule reads well in review and is silent
 * afterwards, until the two disagree.
 *
 * A row fails both ways: on a file that has no reason, and on a reason
 * whose file no longer needs it. A folder ends in `/` and holds the rule
 * whether or not a file in it writes the name today.
 *
 * It reads names, so a rule restated under another name passes. A table is
 * followed through an import's other name and drizzle's `alias`.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import {
  appTree,
  lastNameOf,
  membersReadAt,
  namesHolding,
  SourceTree,
  unwrapped,
  wordsIn,
} from "./source-tree";

type Writes = (file: ts.SourceFile) => boolean;

/**
A rule whose names are its own: a file that says one writes the rule.
*/
function saysAnyOf(...names: readonly string[]): Writes {
  const name = new RegExp(String.raw`\b(?:${names.join("|")})\b`, "u");
  return (file) => wordsIn(file).some((word) => name.test(word));
}

/**
The name a node gives a value: a variable, a field, an enum's member, a
function, a default, or one assigned to.
*/
function givesValueTo(node: ts.Node): string | undefined {
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken
  ) {
    return lastNameOf(node.left);
  }
  return ts.isVariableDeclaration(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isEnumMember(node) ||
    ts.isFunctionDeclaration(node) ||
    ((ts.isBindingElement(node) || ts.isParameter(node)) &&
      node.initializer !== undefined)
    ? node.name?.getText()
    : undefined;
}

/**
A constant declared, with or without its type.
*/
function declares(name: string): Writes {
  return (file) => pickNodes(file, givesValueTo).includes(name);
}

const COMPARISONS = new Set(["eq", "ne", "inArray", "notInArray"]);

/**
A column compared in a query: on either side of a drizzle comparison, or in
the hole of a template.
*/
function compares(table: string, column: string): Writes {
  return (file) => {
    const tables = namesHolding(file, table);
    const comparisons = new Set(
      [...COMPARISONS].flatMap((name) => [...namesHolding(file, name)]),
    );
    const isColumn = (value: ts.Expression): boolean =>
      membersReadAt(unwrapped(value)).some(
        (read) => read.name === column && tables.has(read.of ?? ""),
      );
    const isCompared = (node: ts.Node): boolean =>
      (ts.isTemplateSpan(node) && isColumn(node.expression)) ||
      (ts.isCallExpression(node) &&
        comparisons.has(lastNameOf(node.expression) ?? "") &&
        node.arguments.some((given) => isColumn(given)));
    return pickNodes(file, (node) => isCompared(node) || undefined).length > 0;
  };
}

interface OneOwnerRule {
  readonly rule: string;
  readonly instead: string;
  /**
  A word every file that writes the rule holds: only those are parsed.
  */
  readonly words: readonly string[];
  readonly isWritten: Writes;
  readonly allowed: Readonly<Record<string, string>>;
  /**
  Code the rule must find, and code it must leave.
  */
  readonly finds: readonly string[];
  readonly leaves: readonly string[];
}

const RULES: readonly OneOwnerRule[] = [
  {
    rule: "a page's conditions never take the page down (#995)",
    instead: "conditionsOrNone or entryConditionsOrNone (feed/conditions)",
    words: ["observationsForRuns", "conditionsForRuns"],
    isWritten: saysAnyOf("observationsForRuns", "conditionsForRuns"),
    allowed: {
      "src/modules/weather/": "the reads themselves",
      "src/modules/feed/conditions/": "the reads that degrade are built here",
      "src/modules/safety/review/desk-kit.ts":
        "catches its own failure, since safety imports nothing of feed: the day falls back to the runner's zone",
      "src/modules/account/export-build/export.ts":
        "an export with the weather missing would look whole; the queue tries it again",
      "src/modules/onboarding/time-zone.ts":
        "a zone, not a page's conditions: with none, a day would be said in UTC",
      "src/modules/runs/service.ts":
        "tells a run whose weather was not read from one that has none, which conditionsOrNone cannot; its two pages degrade",
      "src/modules/api/runs.ts":
        "answers 503 when the weather is down: a run is never sent as if it had none",
    },
    finds: [
      "const observed = await observationsForRuns([run]);",
      'import { conditionsForRuns } from "../../weather";',
    ],
    leaves: [
      "await conditionsOrNone([run], context, report);",
      "// observationsForRuns throws",
    ],
  },
  {
    rule: "how long enrichment keeps trying a product (#881)",
    instead: "isSweepOwed or sweepOwed (enrichment)",
    words: [
      "abandonedBefore",
      "ENRICHMENT_RETRY_WINDOW_S",
      "ENRICHMENT_SWEEP_TRIES",
    ],
    isWritten: saysAnyOf(
      "abandonedBefore",
      "ENRICHMENT_RETRY_WINDOW_S",
      "ENRICHMENT_SWEEP_TRIES",
    ),
    allowed: { "src/modules/enrichment/": "the retries are enrichment's" },
    finds: ["product.createdAt > abandonedBefore()"],
    leaves: ["isSweepOwed(product)"],
  },
  {
    rule: "how many of a runner's own entries are read (#1837)",
    instead: "import HISTORY_LIMIT from feed/conditions",
    words: ["HISTORY_LIMIT"],
    isWritten: declares("HISTORY_LIMIT"),
    allowed: {
      "src/modules/feed/conditions/own-history.ts": "its one declaration",
    },
    finds: [
      "const HISTORY_LIMIT = 200;",
      "export const HISTORY_LIMIT: number = 200;",
      "class History { static HISTORY_LIMIT = 200; }",
      "enum Limits { HISTORY_LIMIT = 200 }",
      "HISTORY_LIMIT = 200;",
      "function read(HISTORY_LIMIT = 200) {}",
    ],
    leaves: [".limit(HISTORY_LIMIT)", "const HISTORY_LIMITS = 3;"],
  },
  {
    rule: "whether a kit's photo may be shown (#1601)",
    instead: "publicPhoto or photoItsAuthorSees (safety/rules)",
    words: ["screenStatus"],
    isWritten: compares("entryPhotos", "screenStatus"),
    allowed: {
      "src/modules/safety/": "the rule, and the writers that change the status",
      "src/modules/feed/moderation/missing-photo.ts":
        "whether a photo still waits for screening, not whether it shows",
    },
    finds: [
      "eq(entryPhotos.screenStatus, publicPhotoStatus)",
      "ne(\n  entryPhotos.screenStatus,\n  heldPhotoStatus,\n)",
      "sql`${entryPhotos.screenStatus} = ${status}`",
      "eq(status, entryPhotos.screenStatus)",
      "eq(entryPhotos.screenStatus as Status, status)",
      'const shown = alias(entryPhotos, "shown");\neq(shown.screenStatus, status);',
      'import { entryPhotos as photos } from "../db";\neq(photos.screenStatus, status);',
      'import { eq as is } from "drizzle-orm";\nis(entryPhotos.screenStatus, status);',
    ],
    leaves: ["and(publicPhoto(), kit)", "{ status: entryPhotos.screenStatus }"],
  },
];

function isCovered(entry: string, path: string): boolean {
  return entry.endsWith("/") ? path.startsWith(entry) : path === entry;
}

function writersIn(
  tree: SourceTree,
  { words, isWritten }: Pick<OneOwnerRule, "words" | "isWritten">,
): string[] {
  const files = new Set(words.flatMap((word) => tree.naming(word)));
  return [...files]
    .filter((file) => isWritten(file))
    .map((file) => file.fileName)
    .filter((path) => !path.startsWith("src/db/"));
}

const app = appTree();
describe.each(RULES)("$rule", ({ instead, allowed, ...rule }) => {
  it("is written only where it has a reason to be", () => {
    const writers = writersIn(app, rule);
    const entries = Object.keys(allowed);
    expect(
      writers.filter((path) => entries.every((e) => !isCovered(e, path))),
      `use ${instead}`,
    ).toEqual([]);
    // Every row has a reason that is needed, so an empty scan fails.
    expect(
      entries.filter((e) => writers.every((path) => !isCovered(e, path))),
      "nothing here needs this reason any more",
    ).toEqual([]);
  });

  const planted = (source: string) =>
    writersIn(new SourceTree({ "src/planted.ts": source }), rule);

  it.each(rule.finds)("finds %j", (source) => {
    expect(planted(source)).toEqual(["src/planted.ts"]);
  });

  it.each(rule.leaves)("leaves %j", (source) => {
    expect(planted(source)).toEqual([]);
  });
});
