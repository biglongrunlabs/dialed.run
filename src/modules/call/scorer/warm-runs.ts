import type {
  ClosetPiece,
  PersonalRun,
  WarmRunsWorn,
  WornPiece,
} from "../contract";
import { DIALED } from "./personal";

/**
 * What the runner wore on the too-warm runs among the Call's own counted runs
 * (`scopedRuns`), so this and the band's `warm` count are about the same runs.
 * Each piece once, in `pieceId` order, so the answer does not move with the
 * history's order. A piece the closet no longer holds has no estimate.
 */
export function warmRunsWorn(
  runs: readonly PersonalRun[],
  closet: readonly ClosetPiece[],
  bandFloorC: number,
): WarmRunsWorn {
  const estimates = new Map(
    closet.map((piece) => [piece.pieceId, piece.estimate]),
  );
  const worn = new Map<string, WornPiece>();
  for (const run of runs) {
    if (run.verdict > DIALED) {
      for (const piece of run.worn) worn.set(piece.pieceId, piece);
    }
  }
  return {
    bandFloorC,
    worn: [...worn]
      .toSorted(([a], [b]) => a.localeCompare(b, "en"))
      .map(([pieceId, { group }]) => ({
        pieceId,
        group,
        estimate: estimates.get(pieceId),
      })),
  };
}
