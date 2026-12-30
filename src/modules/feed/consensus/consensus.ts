/**
 * "Your conditions" (E2-lite, D-10/D-16): the consensus block only, no
 * stranger cards. Entries are found by the copy of each run's judged
 * conditions in core (`run_conditions`, D-175). `source='manual'` conditions
 * are excluded.
 *
 * - **No LIMIT, deliberately.** One would answer "the matches among the
 *   newest N" and hide real matches. The band and the window bound the read.
 * - **Five runners or no aggregate**: a privacy floor. It counts runners,
 *   not entries.
 * - **Three days, widened once to fourteen.** The temperature band never
 *   widens, which would answer a different question.
 * - **A group or type under two runners is dropped**, for the floor's reason.
 * - **The viewer's own entries are left out**, so the five are all others.
 * - **So is a runner who turned off "Count my runs in anonymous totals"**
 *   (`count_in_totals`). The block still works for them.
 */
import { and, eq, gte, inArray, lte, ne, notExists, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import {
  outfitEntries,
  runConditions,
  outfitEntryItems,
  userProfiles,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { readInChunks } from "../../../lib/chunked";
import { MIN_RUNNERS } from "../../../lib/contracts";
import { precipClassOf } from "../../../lib/contracts/temperature";
import type { PrecipClass } from "../../../lib/contracts/temperature";
import {
  type Conditions,
  conditionsAt,
  type NowReading,
  nowReadingFor,
  outfitEntriesSelect,
} from "../conditions";
import { garmentTypeOf } from "../../../lib/contracts/garment-fields";
import type { GarmentType } from "../../../lib/contracts/garment-fields";
import type { DialedType } from "./bar-share";
import type { UiGroup } from "../groups";
import { uiGroupFor, uiGroups } from "../groups";
import { publiclyVisibleEntry } from "../../safety/rules";

const DAY_S = 24 * 3600;

/**
 * What a match is made on: the feels-like and the precipitation, and
 * nothing else of a reading. A Call's forecast for an hour to come is
 * matched as a reading for now is (Round 69, 367.4; design 361).
 */
export type MatchedOn = Pick<Conditions, "feelsLikeC" | "precipMm">;

/**
The two windows, in days: the first look, and the one widening.
*/
export const WINDOW_DAYS = [3, 14] as const;
export type WindowDays = (typeof WINDOW_DAYS)[number];

/**
The band either side of the viewer's feels-like. It never widens.
*/
export const BAND_HALF_WIDTH_C = 3;

export const MIN_GROUP_RUNNERS = 2;

// Every countable entry in the window, whatever its conditions. The
// consensus itself reads `matchingEntriesStatement`; the two share
// `countableEntry`. Rhymes with the function of the same name in
// following/profiles.ts, which is one runner's ordered, LIMITed page.
export function recentPublicEntriesStatement(
  database: DrizzleD1Database,
  sinceEpochSeconds: number,
  viewerId?: string,
) {
  // Few columns: the window is unbounded by count, so each one is paid for
  // on every row of it. `createdAt` is the sentence's tie-break, "dialed
  // most recently".
  return outfitEntriesSelect(
    database,
    TALLY_COLUMNS,
    countableEntry(database, sinceEpochSeconds, viewerId),
  );
}

const TALLY_COLUMNS = {
  id: outfitEntries.id,
  runId: outfitEntries.runId,
  userId: outfitEntries.userId,
  verdict: outfitEntries.verdict,
  createdAt: outfitEntries.createdAt,
};

/**
 * Which entries the consensus may count, read live from the entry and its
 * runner whatever narrowed the read (D-175): shared and in standing, in
 * the window, not the viewer's own, and not a runner who turned totals
 * off.
 */
function countableEntry(
  database: DrizzleD1Database,
  sinceEpochSeconds: number,
  viewerId?: string,
) {
  // publiclyVisibleEntry(), not a bare audience test: a removed or
  // pending-review entry must not count, and a missed clause here would skew
  // the aggregate with nothing visible.
  return and(
    publiclyVisibleEntry(),
    gte(outfitEntries.createdAt, sinceEpochSeconds),
    viewerId === undefined ? undefined : ne(outfitEntries.userId, viewerId),
    countsInTotals(database),
  );
}

/**
 * The whole degrees a judged feels-like can floor to and still be within
 * `BAND_HALF_WIDTH_C` of the viewer's: what `run_conditions_band` seeks.
 * A bucket at an end can hold a run just outside the band, which the
 * exact check after it drops.
 */
export function bandBuckets(feelsLikeC: number): number[] {
  const lowest = Math.floor(feelsLikeC - BAND_HALF_WIDTH_C);
  const highest = Math.floor(feelsLikeC + BAND_HALF_WIDTH_C);
  return Array.from(
    { length: highest - lowest + 1 },
    (_unused, offset) => lowest + offset,
  );
}

/**
 * The entries in the viewer's conditions in the window, driven from the
 * copy's band index: `CROSS JOIN` keeps SQLite from starting at the entries
 * instead. The partial index's terms are literals, not bound values, or
 * SQLite cannot prove the index covers the query. The entry and its runner
 * are still read live (`countableEntry`).
 */
export function matchingEntriesStatement(
  database: DrizzleD1Database,
  viewer: MatchedOn,
  sinceEpochSeconds: number,
  viewerId?: string,
) {
  const copy = runConditions;
  const precipitation = precipClassOf(viewer.precipMm);
  // in-list-bounded -- the whole degrees one band spans: 2 x BAND_HALF_WIDTH_C + 1
  const buckets = bandBuckets(viewer.feelsLikeC);
  const distance = sql`abs(${copy.judgedFeelsLikeC} - ${viewer.feelsLikeC})`;
  return database
    .select(TALLY_COLUMNS)
    .from(copy)
    .crossJoin(outfitEntries)
    .where(
      and(
        eq(copy.precipClass, precipitation),
        inArray(copy.judgedBucket, buckets),
        gte(copy.entryCreatedAt, sinceEpochSeconds),
        sql`${copy.entryShared} = 1`,
        sql`${copy.source} != 'manual'`,
        lte(distance, BAND_HALF_WIDTH_C),
        eq(outfitEntries.runId, copy.runId),
        countableEntry(database, sinceEpochSeconds, viewerId),
      ),
    );
}

/**
 * The entry's runner has not turned totals off: a correlated lookup by the
 * profile's primary key. NOT EXISTS rather than a join on
 * `count_in_totals = 1`, because nothing creates a profile row at signup: a
 * runner without one is counted, as the column's default says
 * (`docs/contracts.md`).
 */
function countsInTotals(database: DrizzleD1Database) {
  const thisRunnerOptedOut = and(
    eq(userProfiles.userId, outfitEntries.userId),
    eq(userProfiles.countInTotals, false),
  );
  return notExists(
    database
      .select({ one: sql`1` })
      .from(userProfiles)
      .where(thisRunnerOptedOut),
  );
}

/**
What the block says it matched (round 25): the band in the eyebrow,
`FEELS [41–47°] · DAMP`, and the viewer's own feels-like in the line,
"In 44° and damp".
*/
export interface ConsensusBand {
  feelsC: number;
  minC: number;
  maxC: number;
  precip: PrecipClass;
}

export interface ConsensusGroup {
  group: UiGroup;
  runners: number;
}

/**
 * The block, or why there is none. `windowDays` is in both, as the window
 * that was looked at.
 */
export type ConsensusResult =
  | {
      status: "matched";
      runners: number;
      groups: readonly ConsensusGroup[];
      /**
      The dialed runners among them and the types two or more of them wore,
      for the summary sentence.
      */
      dialed: { runners: number; types: readonly DialedType[] };
      windowDays: WindowDays;
      band: ConsensusBand;
    }
  | {
      status: "too-few";
      windowDays: WindowDays;
      band: ConsensusBand;
    };

/**
 * How many runners matched in a window, and how many of them wore each
 * group.
 *
 * Runners, not entries: one runner's several matching posts are one voice.
 * A runner counts once in a group if any of their matching entries has a
 * garment in it.
 */
export interface MatchTally {
  runners: number;
  groups: Partial<Record<UiGroup, number>>;
  /**
   * The matched runners who called it dialed, for the summary sentence. A
   * runner is dialed if any of their matching entries is; the types are
   * those entries' alone, and a piece with no type is not counted.
   */
  dialed: { runners: number; types: readonly DialedType[] };
}

export async function matchTally(
  viewer: MatchedOn,
  sinceEpochSeconds: number,
  viewerId?: string,
): Promise<MatchTally> {
  const database = coreDb();
  // The band, precipitation, manual exclusion and judging hour are all
  // decided in SQL, against the copy in core.
  const matching = await matchingEntriesStatement(
    database,
    viewer,
    sinceEpochSeconds,
    viewerId,
  );
  const dialed = matching.filter((entry) => entry.verdict === 0);
  const worn = await wornByRunner(
    database,
    matching.map((entry) => entry.id),
  );
  return tallyOf(matching, dialed, worn);
}

function tallyOf(
  matching: readonly { id: string; userId: string }[],
  dialed: readonly { id: string; userId: string; createdAt: number }[],
  worn: readonly WornRow[],
): MatchTally {
  const dialedAt = new Map(dialed.map((entry) => [entry.id, entry.createdAt]));
  return {
    runners: runnersIn(matching),
    groups: groupCounts(worn),
    dialed: {
      runners: runnersIn(dialed),
      types: typeCounts(worn, dialedAt),
    },
  };
}

function runnersIn(entries: readonly { userId: string }[]): number {
  return new Set(entries.map((entry) => entry.userId)).size;
}

interface WornRow {
  entryId: string;
  userId: string;
  group: UiGroup;
  type: GarmentType | undefined;
}

async function wornByRunner(
  database: DrizzleD1Database,
  entryIds: readonly string[],
): Promise<WornRow[]> {
  // Both reads in chunks: every matching entry in the window and every
  // garment worn on them, each past D1's 100-parameter cap for one
  // statement. The join
  // brings each garment row its runner, so no row has to look one up.
  const itemRows = await readInChunks(entryIds, (chunk) =>
    database
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; groupsByRunner reads which runner wore each item in a chunk of entries for the conditions consensus
      .select({
        itemId: outfitEntryItems.itemId,
        entryId: outfitEntryItems.entryId,
        userId: outfitEntries.userId,
      })
      .from(outfitEntryItems)
      .innerJoin(outfitEntries, eq(outfitEntries.id, outfitEntryItems.entryId))
      .where(inArray(outfitEntryItems.entryId, chunk)),
  );
  const garmentById = await garmentKinds(
    database,
    itemRows.map((r) => r.itemId),
  );

  const worn: WornRow[] = [];
  for (const row of itemRows) {
    const garment = garmentById.get(row.itemId);
    // Equivalent mutant: `itemIds` is built from these very rows, so every
    // one of them has a group unless its garment was deleted between the
    // two reads. The guard is what keeps that race from counting a group
    // of `undefined`.
    // Stryker disable next-line ConditionalExpression
    if (!garment) continue;
    worn.push({ entryId: row.entryId, userId: row.userId, ...garment });
  }
  return worn;
}

const kindColumns = {
  id: wardrobeItems.id,
  category: wardrobeItems.category,
  layer: wardrobeItems.layer,
  type: wardrobeItems.type,
};

/**
Each garment's rail group and its type, by id, in chunks under D1's
parameter cap.
*/
async function garmentKinds(
  database: DrizzleD1Database,
  itemIds: readonly string[],
): Promise<Map<string, Pick<WornRow, "group" | "type">>> {
  const garments = await readInChunks([...new Set(itemIds)], (chunk) =>
    database
      .select(kindColumns)
      .from(wardrobeItems)
      .where(inArray(wardrobeItems.id, chunk)),
  );
  return new Map(
    garments.map((g) => [
      g.id,
      { group: uiGroupFor(g.category, g.layer), type: garmentTypeOf(g.type) },
    ]),
  );
}

/**
 * How many runners wore each group. One runner counts at most once per
 * group, however many entries or items put them there.
 */
function groupCounts(
  worn: readonly WornRow[],
): Partial<Record<UiGroup, number>> {
  const runnersByGroup = new Map<UiGroup, Set<string>>();
  for (const row of worn) {
    const runners = runnersByGroup.get(row.group) ?? new Set<string>();
    runners.add(row.userId);
    runnersByGroup.set(row.group, runners);
  }
  return Object.fromEntries(
    [...runnersByGroup].map(([group, runners]) => [group, runners.size]),
  );
}

/**
 * How many dialed runners wore each garment type, two or more to a type.
 * `dialedAt` holds each dialed entry's time, so a worn row outside it is
 * skipped, as is a piece with no type.
 */
function typeCounts(
  worn: readonly WornRow[],
  dialedAt: ReadonlyMap<string, number>,
): DialedType[] {
  const byType = new Map<
    GarmentType,
    { runners: Set<string>; group: UiGroup; lastDialedAt: number }
  >();
  // In rail order, so the first row a type is seen in carries its
  // earliest group.
  for (const row of worn.toSorted(byRail)) {
    const at = dialedAt.get(row.entryId);
    if (at === undefined || row.type === undefined) continue;
    const seen = byType.get(row.type);
    if (seen === undefined) {
      byType.set(row.type, {
        runners: new Set([row.userId]),
        group: row.group,
        lastDialedAt: at,
      });
      continue;
    }
    seen.runners.add(row.userId);
    seen.lastDialedAt = Math.max(seen.lastDialedAt, at);
  }
  return [...byType]
    .map(([type, seen]) => ({
      type,
      runners: seen.runners.size,
      group: seen.group,
      lastDialedAt: seen.lastDialedAt,
    }))
    .filter((row) => row.runners >= MIN_GROUP_RUNNERS)
    .toSorted(byRailThenCount);
}

function byRail(
  a: Readonly<{ group: UiGroup }>,
  b: Readonly<{ group: UiGroup }>,
): number {
  return uiGroups.indexOf(a.group) - uiGroups.indexOf(b.group);
}

/**
 * C's rail group order, then most-worn first, then the type's own name:
 * one order whatever order the rows were read in.
 */
function byRailThenCount(a: DialedType, b: DialedType): number {
  return byRail(a, b) || b.runners - a.runners || a.type.localeCompare(b.type);
}

/**
 * The groups worth a row: two runners or more, most-worn first, and the
 * closet's own group order between equals.
 */
export function shownGroups(
  groups: Partial<Record<UiGroup, number>>,
): ConsensusGroup[] {
  return uiGroups
    .map((group) => ({ group, runners: groups[group] ?? 0 }))
    .filter((row) => row.runners >= MIN_GROUP_RUNNERS)
    .toSorted((a, b) => b.runners - a.runners);
}

export async function yourConditionsConsensus(
  viewer: MatchedOn,
  nowEpochSeconds: number,
  viewerId?: string,
): Promise<ConsensusResult> {
  const band: ConsensusBand = {
    feelsC: viewer.feelsLikeC,
    minC: viewer.feelsLikeC - BAND_HALF_WIDTH_C,
    maxC: viewer.feelsLikeC + BAND_HALF_WIDTH_C,
    precip: precipClassOf(viewer.precipMm),
  };
  for (const windowDays of WINDOW_DAYS) {
    const tally = await matchTally(
      viewer,
      nowEpochSeconds - windowDays * DAY_S,
      viewerId,
    );
    if (tally.runners >= MIN_RUNNERS) {
      return {
        status: "matched",
        runners: tally.runners,
        groups: shownGroups(tally.groups),
        dialed: tally.dialed,
        windowDays,
        band,
      };
    }
  }
  // Every window has been tried, so the answer is the widest one's.
  return { status: "too-few", windowDays: 14, band };
}

/**
 * The consensus for a place, or nothing when its conditions cannot be
 * resolved (law 5): an empty block would claim nobody ran in them, which
 * is not "we do not know". The reading can cost one provider call, counted
 * against the viewer's budget. `now` is a parameter for tests.
 */
export async function consensusAt(
  lat: number,
  lng: number,
  nowEpochSeconds: number,
  viewerId: string,
  now: NowReading = nowReadingFor(viewerId),
): Promise<ConsensusResult | undefined> {
  const viewer = await conditionsAt(lat, lng, nowEpochSeconds, now);
  return viewer && yourConditionsConsensus(viewer, nowEpochSeconds, viewerId);
}
