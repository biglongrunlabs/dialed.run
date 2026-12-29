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
 * It reads names, so a rule restated under another name passes.
 */
import { describe, expect, it } from "vitest";

import { isInstrumented, repoPath, withoutComments } from "./source-text";

const production: Record<string, string> = import.meta.glob(
  ["../../src/**/*.{ts,tsx}", "!../../src/db/**"],
  { query: "?raw", import: "default", eager: true },
);

interface OneOwnerRule {
  readonly rule: string;
  readonly instead: string;
  readonly pattern: RegExp;
  readonly allowed: Readonly<Record<string, string>>;
  /**
  Code the pattern must find, and code it must leave.
  */
  readonly finds: readonly string[];
  readonly leaves: readonly string[];
}

const RULES: readonly OneOwnerRule[] = [
  {
    rule: "a page's conditions never take the page down (#995)",
    instead: "conditionsOrNone or entryConditionsOrNone (feed/conditions)",
    pattern: /\b(?:observationsForRuns|conditionsForRuns)\b/u,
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
        "a run with no conditions offers to set them by hand, over a reading that is there",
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
    pattern:
      /\b(?:abandonedBefore|ENRICHMENT_RETRY_WINDOW_S|ENRICHMENT_SWEEP_TRIES)\b/u,
    allowed: { "src/modules/enrichment/": "the retries are enrichment's" },
    finds: ["product.createdAt > abandonedBefore()"],
    leaves: ["isSweepOwed(product)"],
  },
  {
    rule: "how many of a runner's own entries are read (#1837)",
    instead: "import HISTORY_LIMIT from feed/conditions",
    pattern: /\bHISTORY_LIMIT\s*=/u,
    allowed: {
      "src/modules/feed/conditions/own-history.ts": "its one declaration",
    },
    finds: ["const HISTORY_LIMIT = 200;"],
    leaves: [".limit(HISTORY_LIMIT)", "HISTORY_LIMITS = 3"],
  },
  {
    rule: "whether a kit's photo may be shown (#1601)",
    instead: "publicPhoto or photoItsAuthorSees (safety/rules)",
    pattern:
      /\b(?:eq|ne|inArray|notInArray)\(\s*entryPhotos\.screenStatus\b|\$\{entryPhotos\.screenStatus\}/u,
    allowed: {
      "src/modules/safety/": "the rule, and the writers that change the status",
      "src/modules/feed/moderation/missing-photo.ts":
        "whether a photo still waits for screening, not whether it shows",
    },
    finds: [
      "eq(entryPhotos.screenStatus, publicPhotoStatus)",
      "ne(\n  entryPhotos.screenStatus,\n  heldPhotoStatus,\n)",
      "sql`${entryPhotos.screenStatus} = ${status}`",
    ],
    leaves: ["and(publicPhoto(), kit)", "{ status: entryPhotos.screenStatus }"],
  },
];

function isCovered(entry: string, path: string): boolean {
  return entry.endsWith("/") ? path.startsWith(entry) : path === entry;
}

describe.each(RULES)("$rule", ({ instead, pattern, allowed, ...rule }) => {
  it("is written only where it has a reason to be", () => {
    const writers = Object.entries(production)
      .filter(
        ([, source]) =>
          !isInstrumented(source) && pattern.test(withoutComments(source)),
      )
      .map(([path]) => repoPath(path));
    const entries = Object.keys(allowed);
    expect(
      writers.filter((path) => entries.every((e) => !isCovered(e, path))),
      `use ${instead}`,
    ).toEqual([]);
    // Stryker's rewrite of a file hides it from the scan, so a reason is
    // only stale when its files are there to be read.
    const isRead = (entry: string) =>
      Object.entries(production).every(
        ([path, source]) =>
          !(isCovered(entry, repoPath(path)) && isInstrumented(source)),
      );
    expect(
      entries.filter(
        (e) => isRead(e) && writers.every((path) => !isCovered(e, path)),
      ),
      "nothing here needs this reason any more",
    ).toEqual([]);
  });

  it.each(rule.finds)("finds %j", (source) => {
    expect(pattern.test(withoutComments(source))).toBe(true);
  });

  it.each(rule.leaves)("leaves %j", (source) => {
    expect(pattern.test(withoutComments(source))).toBe(false);
  });
});
