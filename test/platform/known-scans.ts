/**
 * The full reads of a table that `query-plans.ts` lets through, each with
 * its reason (#1338, design 494). A read of a table is billed for every row
 * it walks (`.claude/rules/server.md`, §D1 query discipline).
 *
 * A row here is a decision, not a way to get a test green. A new scan is
 * first a missing `WHERE` or a missing index.
 */

/**
 * Tables that hold only work in hand or a list a person keeps. A row leaves
 * once it is dealt with, so walking the whole table is walking the few rows
 * there are.
 */
export const SMALL_TABLES: Readonly<Record<string, string>> = {
  account_deletions:
    "closures inside their grace period; a purge ends by deleting the row",
  domain_denylist: "the links an operator has refused, added by hand",
  gave_up: "jobs waiting for an operator; a retry or a drop deletes the row",
  held_take_downs: "take-downs a live copyright hold kept",
  invite_codes: "the codes an operator has made",
  outbox: "messages not yet delivered; a delivery deletes the row",
  quarantined_content: "content kept as evidence for a year",
  strava_revocations:
    "tokens still to be revoked; a revocation deletes the row",
  takedown_blocks: "the addresses an operator has blocked",
  verification: "Better Auth's open links, swept once they expire",
};

/**
 * What a sender is called when nothing of this repo is on the stack: a
 * library's own query, or a query returned from an `async` function rather
 * than awaited in it.
 */
export const NO_CALLER = "an unnamed caller";

/**
A place that reads a whole table on purpose.
*/
export interface MeantScan {
  readonly table: string;
  /**
  `<file>#<function>`, the file from `src/` down, as `query-plans.ts` names
  a place. A path from the root would tell the mutation shard picker that
  every test reads that file, and a change to it would run every shard.
  */
  readonly at: string;
  readonly because: string;
}

export const MEANT_SCANS: readonly MeantScan[] = [
  {
    table: "user",
    // `accountCount`, which returns its count rather than awaiting it.
    at: NO_CALLER,
    because: "the Desk's count of every account",
  },
  {
    table: "user",
    at: "modules/account/access/accounts.ts#listAccounts",
    because:
      "the Desk's page of accounts, newest first: it stops at the page, and only a search by part of an address walks on",
  },
  {
    table: "products",
    at: "modules/safety/review/duplicates.ts#duplicateProducts",
    because:
      "the Desk's duplicates report compares the catalogue, in index order, and stops at its cap",
  },
  {
    table: "public_photos",
    at: "modules/ops/public-web/public-photos.ts#deleteStale",
    because:
      "the sweep that finds every public copy the rule no longer admits, whatever changed",
  },
  {
    table: "reports",
    at: "modules/safety/reports/reports.ts#reconcileUnhiddenReports",
    because:
      "the sweep that counts every subject's reports again, in index order",
  },
  {
    table: "entry_photos",
    at: "modules/safety/review/photo-matches.ts#searchesFor",
    because: "nearness of two fingerprints is no index's order",
  },
  {
    table: "wardrobe_items",
    at: "modules/safety/review/photo-matches.ts#searchesFor",
    because: "nearness of two fingerprints is no index's order",
  },
  {
    table: "removed_fingerprints",
    at: "modules/safety/review/removed-fingerprints.ts#removedImagesNear",
    because: "nearness of two fingerprints is no index's order",
  },
  {
    table: "removed_fingerprints",
    at: "modules/safety/review/removed-fingerprints.ts#removedMatchOf",
    because: "nearness of two fingerprints is no index's order",
  },
];
