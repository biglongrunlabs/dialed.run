import { garmentTypeWord } from "../../../lib/contracts/garment-fields";
import type { GarmentType } from "../../../lib/contracts/garment-fields";
import { uiGroups } from "../groups";
import type { UiGroup } from "../groups";

/**
 * The word each consensus bar carries, since colour is never alone (rule
 * 10): All is every matched runner, Most is more than half, Some is
 * anything less.
 *
 * A bar is read against the matched runners, never against the other bars:
 * groups overlap, so two bars can both read Most.
 */
export type BarShare = "all" | "most" | "some";

/**
Each row with its word, in the rows' own order, out of `matched` runners.
*/
export function withShares<Row extends { readonly runners: number }>(
  rows: readonly Row[],
  matched: number,
): { row: Row; share: BarShare }[] {
  return rows.map((row) => ({ row, share: shareOf(row.runners, matched) }));
}

function shareOf(runners: number, matched: number): BarShare {
  if (runners >= matched) return "all";
  return runners * 2 > matched ? "most" : "some";
}

export const SHARE_WORDS = {
  all: "All",
  most: "Most",
  some: "Some",
} as const satisfies Record<BarShare, string>;

/**
 * One garment type the dialed runners wore, two or more of them to it:
 * the sentence's unit (round 49, R49·137a′).
 */
export interface DialedType {
  type: GarmentType;
  runners: number;
  /**
  The earliest of C's rail groups it was worn in, for the clause's order.
  */
  group: UiGroup;
  /**
  When it was last dialed, for the tie-break past three.
  */
  lastDialedAt: number;
}

/**
 * E2-lite's summary sentence (Feed board, through round 27; round 47 #114;
 * round 49 #137): what the matched runners who called it dialed wore, in
 * round 35 #54's share words over those runners alone, led by how many
 * they are (owner, 2026-12-24) — "Of the 3 who got it right, most wore
 * long sleeve and shorts. Some added gloves."
 *
 * - **Types, not groups** (137a′): each in the sentence's own word,
 *   `garmentTypeWord`. No fallback to category (137b′): each type is
 *   named at its own strength, and #114's fewer-than-2 rule has already
 *   dropped any that fewer than 2 wore.
 * - **Tiers** (137c′): clauses go All, then Most, then Some. The first
 *   reads "Of the {n} who got it right, {all, most or some} wore" and each
 *   later one "added". There is no merge.
 * - **At most three to a clause** (137b′): past three, the lowest counts
 *   drop, ties to the one dialed most recently. Those kept go in C's rail
 *   group order, then by count.
 * - **A serial comma** (137c): "long sleeve, shorts, and gloves".
 *
 * No dialed runners, or no type two to it, is no sentence: the block
 * above it still stands.
 */
export function summarySentence(
  dialed: Readonly<{ runners: number; types: readonly DialedType[] }>,
): string | undefined {
  const shares = withShares(dialed.types, dialed.runners);
  const clauses = SHARE_ORDER.map((share) => ({
    share,
    types: clauseTypes(
      shares.filter((bar) => bar.share === share).map((bar) => bar.row),
    ),
  })).filter((clause) => clause.types.length > 0);
  if (clauses.length === 0) return undefined;
  const list = new Intl.ListFormat("en");
  return clauses
    .map(({ share, types }, index) => {
      const named = list.format(types.map((row) => garmentTypeWord(row.type)));
      return index === 0
        ? `Of the ${String(dialed.runners)} who got it right, ${SHARE_WORDS[share].toLowerCase()} wore ${named}.`
        : `${SHARE_WORDS[share]} added ${named}.`;
    })
    .join(" ");
}

const CLAUSE_MAX = 3;

/**
 * One clause's types: the three strongest, ties to the most recently
 * dialed, then put in rail group order. The second sort is stable, so
 * within a group they stay by count.
 */
function clauseTypes(types: readonly DialedType[]): DialedType[] {
  return types
    .toSorted(
      (a, b) => b.runners - a.runners || b.lastDialedAt - a.lastDialedAt,
    )
    .slice(0, CLAUSE_MAX)
    .toSorted((a, b) => uiGroups.indexOf(a.group) - uiGroups.indexOf(b.group));
}

const SHARE_ORDER = [
  "all",
  "most",
  "some",
] as const satisfies readonly BarShare[];
