/**
 * B2's view model: everything the answer screen shows, as plain data a
 * later screen renders (#457). Measured lines come in both forms, drawn
 * and said; the screen renders them and formats nothing.
 */
import { type TempUnit, type UiGroup, uiGroups } from "../../../lib/contracts";
import type { CallResult } from "../contract";
import type { B2Header } from "./header";
import { callHeader } from "./header";
import type { Line } from "./lines";
import { pieceEvidenceLine } from "./lines";
import { kitParagraph } from "./paragraph";
import { whyNot, type WhyNot } from "./why-not";

export interface B2Piece {
  pieceId: string;
  /**
   * The runner's own name for the piece; absent when the lookup lacks it.
   */
  name?: string | undefined;
  line: Line;
}

/**
 * A why-not with the piece it asks about, which the screen keys its
 * disclosure rows by.
 */
export interface WhyNotRow extends WhyNot {
  pieceId: string;
}

export interface B2View {
  header: B2Header;
  pieces: readonly B2Piece[];
  paragraph?: string | undefined;
  /**
   * The pieces B2 offers "Why not the X?" for, each with its answer, in
   * the order the closet draws its groups (365).
   */
  whyNot: readonly WhyNotRow[];
}

export interface B2Options {
  unit: TempUnit;
  /**
   * Piece id to the runner's own name for it (user-generated: passed in,
   * never kept here).
   */
  names: ReadonlyMap<string, string>;
}

/**
 * The pieces offered a "why not": in each group, the best-ranked piece the
 * kit did not choose. That is the runner-up in a group the kit chose, and
 * the best piece of a group it left out (B2's vest). A piece with no
 * answer is not offered. One a group, so group order is the whole order.
 */
function whyNotRows(
  result: CallResult,
  names: ReadonlyMap<string, string>,
): WhyNotRow[] {
  const chosen = new Set(result.kit.map((piece) => piece.pieceId));
  const offered = new Set<UiGroup>();
  const rows = new Map<UiGroup, WhyNotRow>();
  for (const { pieceId, group } of result.ranking) {
    if (chosen.has(pieceId) || offered.has(group)) continue;
    offered.add(group);
    const answered = whyNot(result, pieceId, names);
    if (answered !== undefined) rows.set(group, { pieceId, ...answered });
  }
  return uiGroups.flatMap((group) => rows.get(group) ?? []);
}

export function b2View(result: CallResult, options: B2Options): B2View {
  const { unit, names } = options;
  return {
    header: callHeader(result),
    pieces: result.kit.map((piece) => ({
      pieceId: piece.pieceId,
      name: names.get(piece.pieceId),
      line: pieceEvidenceLine(piece, unit),
    })),
    paragraph: kitParagraph(result, names),
    whyNot: whyNotRows(result, names),
  };
}
