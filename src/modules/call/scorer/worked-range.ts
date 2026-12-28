import type { TempRange } from "../../../lib/contracts/thermal";
import type { PersonalRun } from "../contract";
import { DIALED } from "./personal";

/**
 * The range a piece has worked at: the coldest and warmest feel of its dialed
 * runs, leaving out any it was flagged on. The feel is not shifted for effort,
 * because this is a range to show beside the weather. It is a record, not a
 * limit: one dialed run gives a range one point wide.
 *
 * Nothing in the app calls it yet.
 */
export function workedRange(
  pieceId: string,
  history: readonly PersonalRun[],
): TempRange | undefined {
  const feels = history
    .filter(
      (run) =>
        run.verdict === DIALED &&
        run.worn.some(
          (piece) => piece.pieceId === pieceId && piece.flag === undefined,
        ),
    )
    .map((run) => run.judgedFeelsLikeC);
  return feels.length === 0
    ? undefined
    : { lowC: Math.min(...feels), highC: Math.max(...feels) };
}
