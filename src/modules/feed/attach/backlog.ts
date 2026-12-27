import { and, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";

import {
  outfitEntries,
  outfitEntryItems,
  runs,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb, primaryCoreDb } from "../../../env";
import { observationsForEntries, observationsForRuns } from "../conditions";
import { attachKit } from "../entries";
import { changedSinceLoaded } from "../../../lib/seen-revision";
import { pinPrimary } from "../../../lib/sql/d1-session";
import { firstColumnWhere } from "../../../lib/sql/keyed-read";
import { nearestMatch, type BestMatch, type HistoryEntry } from "./prefill";
import type {
  Backlog,
  BacklogOwnKit,
  BacklogSuggestion,
} from "../../../lib/contracts";
import { readInChunks } from "../../../lib/chunked";
import { viewerZone } from "../../notifications";
import { countAwaitingVerdict, runsAwaitingVerdict } from "../../runs/awaiting";

/**
 * DS2, the verdict backlog: the table's reads, and the save of a row that has
 * no kit yet. A row over a kit its run already has is saved by `judgeKit`.
 *
 * In `feed` because outfit entries, verdicts and the prefill are the feed's.
 * The table is `modules/runs/components/VerdictBacklog`; the shapes the two
 * share are in `lib/contracts/backlog.ts`.
 */

/**
 * How many rows the table will show. A cap for the SQL LIMIT, not a
 * `.slice()` over rows D1 has already scanned and billed for.
 */
const BACKLOG_LIMIT = 50;

/**
 * How much history the suggestion looks back over — the same window
 * `nearestPriorEntry` uses, and for the same reason: own history is small
 * at MVP scale and the read is index-backed via `entries_user_created`.
 */
const HISTORY_LIMIT = 200;

/**
 * Runs this runner has logged that still await a verdict, oldest first.
 *
 * No filter on `source`: a manual run abandoned halfway through the flow
 * belongs here as much as an imported one, and a filter would hide it.
 */
async function unjudgedRuns(userId: string) {
  // The runs module's one definition, which the bell counts too: no entry, or
  // an entry with no verdict, at any age. A row that already has a kit is
  // saved through `judgeKit`, which leaves the kit.
  return runsAwaitingVerdict(coreDb(), userId, BACKLOG_LIMIT);
}

/**
 * The runner's own recent entries, with the run each was worn on. Read once
 * for the whole table: `nearestMatch` is asked per row against it.
 */
async function ownHistory(userId: string): Promise<
  (HistoryEntry & {
    wornAt: number;
  })[]
> {
  return coreDb()
    .select({
      id: outfitEntries.id,
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; ownHistory is the same window as own-history.ts's recentOwnEntries plus each run's start (wornAt), which needs the join to runs that recentOwnEntries does not make
      runId: outfitEntries.runId,
      verdict: outfitEntries.verdict,
      createdAt: outfitEntries.createdAt,
      wornAt: runs.startedAt,
    })
    .from(outfitEntries)
    .innerJoin(runs, eq(runs.id, outfitEntries.runId))
    .where(eq(outfitEntries.userId, userId))
    .orderBy(desc(outfitEntries.createdAt))
    .limit(HISTORY_LIMIT);
}

/**
 * A kit's pieces, as ids and as names. `kitsFor` reads them for the whole
 * table, keyed by entry: the suggested entries' kits, and those already on the
 * rows' runs. The two lists are read in separate statements: each holds up to
 * `BACKLOG_LIMIT`, and together they would be D1's whole hundred parameters.
 */
interface Kit {
  itemIds: string[];
  itemNames: string[];
}

/**
A kit as it was worn, and what of it a new kit may still hold.
*/
interface WornKit {
  worn: Kit;
  wearable: Kit;
}

async function kitsFor(ask: {
  entryIds: readonly string[];
  runIds: readonly string[];
}): Promise<Map<string, WornKit>> {
  const database = coreDb();
  const kitRows = (where: SQL) =>
    database
      .select({
        entryId: outfitEntryItems.entryId,
        itemId: outfitEntryItems.itemId,
        name: wardrobeItems.name,
        retired: wardrobeItems.retired,
      })
      .from(outfitEntryItems)
      .innerJoin(outfitEntries, eq(outfitEntries.id, outfitEntryItems.entryId))
      .leftJoin(wardrobeItems, eq(wardrobeItems.id, outfitEntryItems.itemId))
      .where(where);
  const [suggested, onRuns] = await Promise.all([
    readInChunks(ask.entryIds, (chunk) =>
      kitRows(inArray(outfitEntryItems.entryId, chunk)),
    ),
    readInChunks(ask.runIds, (chunk) =>
      kitRows(inArray(outfitEntries.runId, chunk)),
    ),
  ]);
  // A suggested entry on a run still awaiting its verdict is named by both
  // lists; its pieces are kept once, from the first read.
  const named = new Set(ask.entryIds);
  const rows = [
    ...suggested,
    ...onRuns.filter((row) => !named.has(row.entryId)),
  ];

  const kits = new Map<string, WornKit>();
  for (const row of rows) {
    const kit = kits.get(row.entryId) ?? {
      worn: { itemIds: [], itemNames: [] },
      wearable: { itemIds: [], itemNames: [] },
    };
    kits.set(row.entryId, kit);
    kit.worn.itemIds.push(row.itemId);
    // A garment the runner has since deleted leaves its id on the entry
    // with no row to name it: the chip is dropped rather than drawn empty.
    if (row.name === null) continue;
    kit.worn.itemNames.push(row.name);
    // The save refuses a new kit with a retired or deleted piece, so a
    // suggestion never holds one (#2242).
    if (row.retired === true) continue;
    kit.wearable.itemIds.push(row.itemId);
    kit.wearable.itemNames.push(row.name);
  }
  return kits;
}

/**
 * How many runs are waiting, for the feed's "Clear the queue ›".
 *
 * A count rather than the rows: the link needs one number and the table
 * needs everything, and running the full assembly to decide whether to
 * draw a link would cost three reads and a weather round trip on every
 * feed load.
 *
 * Every run that waits, past the table's cap (#2293; owner,
 * 2026-12-24): the table shows its first fifty at a time, and the
 * number capped there read as all of them.
 */
export async function unjudgedRunCount(userId: string): Promise<number> {
  return countAwaitingVerdict(coreDb(), userId);
}

export async function verdictBacklog(userId: string): Promise<Backlog> {
  const database = coreDb();
  const unjudged = await unjudgedRuns(userId);

  // No early return for an empty backlog: every step below already answers
  // nothing for one, so the guard would be an equivalent mutant.
  //
  // The two weather reads are assembled in code because DIALED_WEATHER is a
  // separate database and D1 cannot join across them (law 8c). The runner's
  // saved zone dates a row with no observed zone.
  const history = await ownHistory(userId);
  // The runner's own runs, whose weather they may have just set (#2248).
  pinPrimary("weather");
  const [rowConditions, historyConditions, home] = await Promise.all([
    observationsForRuns(unjudged),
    observationsForEntries(database, history),
    viewerZone(database, userId),
  ]);

  const matched = unjudged.map((run) => {
    const conditions = rowConditions.get(run.id);
    return {
      run,
      conditions,
      // A run that already has a kit is offered no other: it saves its
      // verdict against the kit it has.
      best:
        conditions === undefined || run.entryId !== null
          ? undefined
          : nearestMatch(history, historyConditions, conditions),
    };
  });

  // The revisions are read before the kits (design 321): the pieces a row
  // shows are then never older than the revision it sends back, so a change
  // in between is refused rather than judged.
  const owned = await ownEntriesOf(unjudged.map((run) => run.id));
  const kits = await kitsFor({
    entryIds: matched
      .flatMap(({ best }) => best ?? [])
      .map((best) => best.entry.id),
    runIds: unjudged.map((run) => run.id),
  });

  return {
    rows: matched.map(({ run, conditions, best }) => ({
      runId: run.id,
      startedAt: run.startedAt,
      durationS: run.durationS,
      distanceM: run.distanceM,
      conditions,
      kit: existingKit(owned.get(run.id), kits),
      suggestion: suggestionFrom(best, kits),
    })),
    runnerZone: home.homeZone,
  };
}

/**
 * The kit a row's run already has, or none when it has no entry.
 *
 * An entry with no garments is still a kit the runner chose — nothing —
 * and the row draws it as such rather than offering to replace it, which
 * `attachKit` would not do.
 */
function existingKit(
  own: OwnEntry | undefined,
  kits: ReadonlyMap<string, WornKit>,
): BacklogOwnKit | undefined {
  if (own === undefined) return undefined;
  const kit = kits.get(own.entryId)?.worn ?? { itemIds: [], itemNames: [] };
  return {
    entryId: own.entryId,
    itemIds: kit.itemIds,
    itemNames: kit.itemNames,
    revision: own.revision,
  };
}

interface OwnEntry {
  entryId: string;
  revision: number;
}

/**
 * The entry each row's run already has, with its revision (design 321,
 * #1404): what a row over a kit sends back with its verdict, so a late
 * duplicate of it cannot undo a verdict changed since. By run, so a run
 * with no entry simply has none here, and unjudged only: one judged since
 * the queue was read is not offered, so its row's save is refused rather
 * than written over a verdict the table never showed. One read for the
 * table.
 */
async function ownEntriesOf(
  runIds: readonly string[],
): Promise<Map<string, OwnEntry>> {
  const database = coreDb();
  const columns = {
    runId: outfitEntries.runId,
    entryId: outfitEntries.id,
    revision: outfitEntries.revision,
  };
  const rows = await readInChunks(runIds, (chunk) => {
    const unjudged = isNull(outfitEntries.verdict);
    return database
      .select(columns)
      .from(outfitEntries)
      .where(and(inArray(outfitEntries.runId, chunk), unjudged));
  });
  return new Map(
    rows.map((row) => [
      row.runId,
      { entryId: row.entryId, revision: row.revision },
    ]),
  );
}

/**
 * A suggestion, or nothing — separate so the row builder above reads as
 * one shape rather than as a nested conditional.
 *
 * A match whose kit came back empty is no suggestion at all: an entry with
 * no garments on it is one the runner saved without attaching anything,
 * and offering "same as that" offers nothing. So is one whose pieces are
 * all retired or deleted since.
 */
function suggestionFrom(
  best: BestMatch<HistoryEntry & { wornAt: number }> | undefined,
  kits: ReadonlyMap<string, WornKit>,
): BacklogSuggestion | undefined {
  if (best === undefined) return undefined;
  const kit = kits.get(best.entry.id)?.wearable;
  if (kit === undefined || kit.itemIds.length === 0) return undefined;
  return {
    entryId: best.entry.id,
    itemIds: kit.itemIds,
    itemNames: kit.itemNames,
    wornAt: best.entry.wornAt,
    timeZone: best.conditions.timeZone,
  };
}

/**
 * Save one row: the kit and the verdict together, in `attachKit`'s one batch,
 * because one press is both and half of it is a state nobody asked for.
 *
 * `attachKit` stays the only function that creates an outfit entry. The row's
 * key (law 8b, design 321) means a late duplicate after a Retract makes
 * nothing. A row over a run that has a kit is `judgeKit`'s instead.
 */
export async function saveBacklogRow(input: {
  userId: string;
  runId: string;
  itemIds: readonly string[];
  verdict: number;
  idempotencyKey: string;
}): Promise<{ entryId: string; revision: number }> {
  const entryId = await attachKit(input);
  // The revision the create made, not the entry's revision now: a repeat
  // answered after another tab changed the kit must not hand the row a
  // revision for pieces and a verdict it never showed.
  const stored = await firstColumnWhere(
    primaryCoreDb(),
    outfitEntries,
    outfitEntries.verdict,
    eq(outfitEntries.id, entryId),
  );
  // A repeat by the row's key whose verdict the runner changed after its
  // answer was lost: the first press stands, and this one is refused
  // rather than said saved, so the table never shows a verdict the kit
  // does not hold.
  if (stored !== undefined && stored !== input.verdict) {
    throw changedSinceLoaded();
  }
  return { entryId, revision: CREATED_REVISION };
}

/**
The revision an entry is made at (`outfit_entries.revision`'s default).
*/
const CREATED_REVISION = 0;
