/**
 * The runner's own runs, as the Call's personal layer reads them: every run
 * with a verdict and settled weather, each with what was worn on it.
 *
 * Read from `run_conditions`, the copy in core of each run's judged conditions
 * (D-175), so nothing here crosses to the weather database.
 * `test/feed/run-conditions-pin.test.ts` pins its SQL feel to
 * `judgedFeelsLikeC`.
 *
 * This is the runner's own layer: typed-weather and private runs count, and
 * nothing here reads an audience or a moderation state.
 */
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";

import type { coreDb } from "../../../env";
import {
  outfitEntries,
  outfitEntryItems,
  runConditions,
  runs,
  wardrobeItems,
} from "../../../db/schema-core";
import {
  CONDITIONS_SOURCES,
  uiGroupFor,
  verdictScale,
} from "../../../lib/contracts";
import { PRECIP_LEVELS } from "../../../lib/contracts/temperature";
import { celsius } from "../../../lib/sized";
import { countedConditionsOf, countWhere } from "../../feed/conditions";
import type { PersonalRun, WornPiece } from "../contract";

type CoreDb = ReturnType<typeof coreDb>;

const countedColumns = {
  runId: runConditions.runId,
  startedAt: runs.startedAt,
  effort: runs.effort,
  judgedFeelsLikeC: runConditions.judgedFeelsLikeC,
  precip: runConditions.precipClass,
  source: runConditions.source,
  verdict: runConditions.verdict,
};

const wornColumns = {
  runId: outfitEntries.runId,
  pieceId: wardrobeItems.id,
  category: wardrobeItems.category,
  layer: wardrobeItems.layer,
  flag: outfitEntryItems.flag,
};

/**
 * The runs that count, newest first: the copy holds a verdict and a judged
 * feel (`countedConditionsOf`). A verdict with no settled weather has no band to be counted in,
 * and settled weather with no verdict has told the Call nothing.
 *
 * `source` is the copy's: where the conditions came from. `runs.source`
 * is how the run was logged, and is not read.
 */
export function countedRunsOf(db: CoreDb, runnerId: string) {
  return db
    .select(countedColumns)
    .from(runConditions)
    .innerJoin(runs, eq(runs.id, runConditions.runId))
    .where(countedConditionsOf(runnerId))
    .orderBy(desc(runs.startedAt), asc(runConditions.runId));
}

/**
 * Every piece on every kit of the runner's, with the garment's category and
 * layer as they are today. Retired garments are here: retiring a piece does not
 * unwear it.
 *
 * Select one `id` only: two joined `id` columns would come back as one.
 */
export function wornPiecesOf(db: CoreDb, runnerId: string) {
  return wornJoined(db)
    .where(eq(outfitEntries.userId, runnerId))
    .orderBy(asc(wardrobeItems.id));
}

/**
 * Whether the runner has given any verdict, counted or not: with none counted,
 * the screen says why.
 */
export async function hasAnyVerdict(
  db: CoreDb,
  runnerId: string,
): Promise<boolean> {
  const verdicts = await countWhere(
    db,
    outfitEntries,
    and(eq(outfitEntries.userId, runnerId), isNotNull(outfitEntries.verdict)),
  );
  return verdicts > 0;
}

function wornJoined(db: CoreDb) {
  return db
    .select(wornColumns)
    .from(outfitEntries)
    .innerJoin(outfitEntryItems, eq(outfitEntryItems.entryId, outfitEntries.id))
    .innerJoin(wardrobeItems, eq(wardrobeItems.id, outfitEntryItems.itemId));
}

type CountedRunRow = Awaited<ReturnType<typeof countedRunsOf>>[number];
type WornPieceRow = Awaited<ReturnType<typeof wornPiecesOf>>[number];

/**
 * What a counted run's copy must hold. The columns are nullable, so the row is
 * parsed: a copy with half its weather, or a verdict off the scale, is left out
 * and reported.
 */
const judged = z.object({
  judgedFeelsLikeC: celsius(),
  precip: z.enum(PRECIP_LEVELS),
  source: z.enum(CONDITIONS_SOURCES),
  verdict: z.literal(verdictScale.map((step) => step.value)),
});

function wornByRun(
  pieces: readonly WornPieceRow[],
): ReadonlyMap<string, WornPiece[]> {
  const byRun = new Map<string, WornPiece[]>();
  for (const piece of pieces) {
    const worn = byRun.get(piece.runId) ?? [];
    worn.push({
      pieceId: piece.pieceId,
      group: uiGroupFor(piece.category, piece.layer),
      flag: piece.flag ?? undefined,
    });
    byRun.set(piece.runId, worn);
  }
  return byRun;
}

/**
 * A counted run left out because its copy failed `judged`: the run's id
 * and the fields that failed, never what any field held.
 */
export interface DroppedRun {
  runId: string;
  fields: readonly string[];
}

/**
 * The history, in the order the runs came. A run with no pieces is still a
 * verdict in its band. A run whose copy fails its parse is left out and
 * `report` is told: one broken row costs the runner one run, not the Call (laws
 * 5 and 6).
 */
export function historyFrom(
  counted: readonly CountedRunRow[],
  pieces: readonly WornPieceRow[],
  report: (dropped: DroppedRun) => void,
): PersonalRun[] {
  const worn = wornByRun(pieces);
  const history: PersonalRun[] = [];
  for (const row of counted) {
    const parsed = judged.safeParse(row);
    if (parsed.success) {
      history.push({
        runId: row.runId,
        startedAt: row.startedAt,
        ...parsed.data,
        effort: row.effort ?? undefined,
        worn: worn.get(row.runId) ?? [],
      });
    } else {
      report({
        runId: row.runId,
        fields: parsed.error.issues.flatMap((issue) => issue.path.map(String)),
      });
    }
  }
  return history;
}
