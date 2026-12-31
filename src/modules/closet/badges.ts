import type { PerformanceSummary } from "./service";

/**
 * Board C's computed badges and its SORT: MOST DIALED.
 *
 * MOST DIALED is the one piece in view with the highest dialed share at ≥5
 * judged runs: a tie, or a piece never dialed, gives none. RETIRE? is a
 * piece at ≥5 judged runs with ≤25% dialed and ≥3 off the same way; it is
 * never also MOST DIALED. A retired piece wears neither.
 */

/**
Judged runs a piece needs before either badge reads it.
*/
export const BADGE_MIN_JUDGED = 5;

/**
RETIRE?'s ceiling on the dialed share, and its floor on runs off one way.
*/
const RETIRE_MAX_SHARE = 0.25;
const RETIRE_MIN_OFF = 3;

export type TileBadge = "mostDialed" | "retire";

export interface BadgeInput {
  id: string;
  retired: boolean;
  summary: PerformanceSummary | undefined;
}

function dialedShare(summary: PerformanceSummary): number {
  return summary.dialedCount / summary.verdictCount;
}

function isRead(piece: BadgeInput): piece is BadgeInput & {
  summary: PerformanceSummary;
} {
  return (
    !piece.retired &&
    piece.summary !== undefined &&
    piece.summary.verdictCount >= BADGE_MIN_JUDGED
  );
}

function isRetireCandidate(summary: PerformanceSummary): boolean {
  return (
    dialedShare(summary) <= RETIRE_MAX_SHARE &&
    Math.max(summary.warmCount, summary.coldCount) >= RETIRE_MIN_OFF
  );
}

/**
 * Each badged piece's badge, from the pieces the grid shows now: MOST
 * DIALED follows the filters, because it is the best of what is in view.
 */
export function tileBadges(
  visible: readonly BadgeInput[],
): Map<string, TileBadge> {
  const badges = new Map<string, TileBadge>();
  const read = visible.filter((piece) => isRead(piece));
  for (const piece of read) {
    if (isRetireCandidate(piece.summary)) badges.set(piece.id, "retire");
  }
  const contenders = read.filter(
    (piece) => !badges.has(piece.id) && piece.summary.dialedCount > 0,
  );
  const top = Math.max(
    ...contenders.map((piece) => dialedShare(piece.summary)),
  );
  const leaders = contenders.filter(
    (piece) => dialedShare(piece.summary) === top,
  );
  // A tie names nobody, so the badge goes only where one piece leads.
  if (leaders.length !== 1) return badges;
  for (const leader of leaders) badges.set(leader.id, "mostDialed");
  return badges;
}

/**
 * SORT: MOST DIALED's order within active or retired: pieces with ≥5 judged
 * runs first, so one dialed once never outranks one dialed 9 times in 10;
 * then the higher dialed share, then more judged runs. Equal pieces keep
 * the order they came in.
 */
export function compareMostDialed(
  a: PerformanceSummary | undefined,
  b: PerformanceSummary | undefined,
): number {
  return (
    standing(b) - standing(a) ||
    shareOf(b) - shareOf(a) ||
    (b?.verdictCount ?? 0) - (a?.verdictCount ?? 0)
  );
}

/**
1 when the badges can read the piece, else 0.
*/
function standing(summary: PerformanceSummary | undefined): number {
  return (summary?.verdictCount ?? 0) >= BADGE_MIN_JUDGED ? 1 : 0;
}

/**
The dialed share, 0 for a piece never judged rather than 0 / 0.
*/
function shareOf(summary: PerformanceSummary | undefined): number {
  return (summary?.dialedCount ?? 0) / Math.max(summary?.verdictCount ?? 0, 1);
}
