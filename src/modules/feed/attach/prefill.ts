/**
 * A2's prefill: the runner's own past entry nearest in feels-like, in the same
 * precip class as the run being attached; the most recent on a tie. Each past
 * run is read at its worst hour (D-165). `nearestMatch` is the one notion of
 * "nearest conditions", and the verdict backlog uses it too.
 */
import { and, eq, exists } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import {
  outfitEntries,
  outfitEntryItems,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { precipClassOf } from "../../../lib/contracts/temperature";
import {
  type Conditions,
  observationsForEntries,
  recentOwnEntries,
} from "../conditions";
import { judgedFeelsLikeC } from "../judged-conditions";
import { viewerZone } from "../../notifications";

export interface PrefillCandidate {
  entryId: string;
  itemIds: string[];
  conditions: Conditions;
  /**
   * When the kit's run started: the card names the day it was worn, not
   * the day its entry was saved.
   */
  startedAt: number;
  /**
   * The runner's saved zone, which that run is dated in when its
   * observation names none (`runDayOf`; #925, #1578).
   */
  runnerZone: string | undefined;
  feelsLikeDeltaC: number;
}

/**
 * One entry of the runner's own history, as much of it as the match needs.
 */
export interface HistoryEntry {
  id: string;
  runId: string;
  /**
   * What decides the hour the entry is read at (`judgedFeelsLikeC`).
   */
  verdict: number | null;
  createdAt: number;
}

/**
 * The winning entry, handed back whole: generic on the caller's row type, so
 * the extra columns a caller reads (the day a kit was worn) come back with it.
 */
export interface BestMatch<T extends HistoryEntry = HistoryEntry> {
  entry: T;
  conditions: Conditions;
  feelsLikeDeltaC: number;
}

/**
 * The nearest prior entry to `target`, among a history already read. Pure, so
 * the verdict backlog can ask it once per row against one read.
 *
 * `history` must be ordered newest first: the strict `<` then keeps the most
 * recent entry at a given delta, with no tie-break.
 */
export function nearestMatch<T extends HistoryEntry>(
  history: readonly T[],
  observations: ReadonlyMap<string, Conditions>,
  target: Conditions,
): BestMatch<T> | undefined {
  const targetPrecip = precipClassOf(target.precipMm);

  let best: BestMatch<T> | undefined;
  for (const entry of history) {
    const observation = observations.get(entry.runId);
    if (!observation || precipClassOf(observation.precipMm) !== targetPrecip)
      continue;
    // A past run at its worst hour (D-165, owner 2026-11-06), as its
    // conditions are read everywhere else. The target is the run being
    // attached or awaiting a verdict: unrated, so its judged hour is the
    // starting one, `feelsLikeC` itself.
    const delta = Math.abs(
      judgedFeelsLikeC(observation, entry.verdict) - target.feelsLikeC,
    );
    if (!best || delta < best.feelsLikeDeltaC) {
      best = { entry, conditions: observation, feelsLikeDeltaC: delta };
    }
  }
  return best;
}

/**
 * The pieces of past kits that a new kit may still hold: the save refuses
 * a retired or deleted one (#2242).
 */
function wearablePieces(database: DrizzleD1Database) {
  return database
    .select({ itemId: outfitEntryItems.itemId })
    .from(outfitEntryItems)
    .innerJoin(
      wardrobeItems,
      and(
        eq(wardrobeItems.id, outfitEntryItems.itemId),
        eq(wardrobeItems.retired, false),
      ),
    );
}

/**
 * The nearest past kit with something in it still to wear. One whose every
 * piece is retired or deleted is passed over: A2 drew it as an empty Most
 * likely card, and That's it then asked for a piece (#2275).
 */
export async function nearestPriorEntry(
  userId: string,
  currentConditions: Conditions,
): Promise<PrefillCandidate | undefined> {
  const database = coreDb();
  const stillWearable = wearablePieces(database).where(
    eq(outfitEntryItems.entryId, outfitEntries.id),
  );
  const own = await recentOwnEntries(database, userId, exists(stillWearable));
  // Equivalent mutant: with no history `nearestMatch` finds nothing, and the
  // answer is undefined anyway. The return saves the zone read for a runner
  // with no entries, as on their first attach.
  // Stryker disable next-line ConditionalExpression
  if (own.length === 0) return undefined;

  const [observations, home] = await Promise.all([
    observationsForEntries(database, own),
    viewerZone(database, userId),
  ]);
  const best = nearestMatch(own, observations, currentConditions);
  if (!best) return undefined;

  const items = await wearablePieces(database).where(
    eq(outfitEntryItems.entryId, best.entry.id),
  );

  return {
    entryId: best.entry.id,
    itemIds: items.map((i) => i.itemId),
    conditions: best.conditions,
    startedAt: best.entry.startedAt,
    runnerZone: home.homeZone,
    feelsLikeDeltaC: best.feelsLikeDeltaC,
  };
}
