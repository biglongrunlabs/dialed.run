/**
 * How the screen reads what `call/evidence` hands it: a drawn line's
 * parts, and the count toward the first Call.
 */
import { CALL_VERDICT_THRESHOLD } from "../../../lib/contracts";
import type { B2Header } from "../evidence";
import { countedWords } from "./words";

/**
 * The mark between a line's parts, as the evidence table types it.
 */
export const PART_MARK = " · ";

/**
 * A shown line as B2 draws it (Round 62, 364.1): it wraps only at its
 * marks, so it comes back as the parts between them.
 */
export function drawn(shown: string): readonly string[] {
  return shown.split(PART_MARK);
}

/**
 * The verdicts counted toward the first Call, from C0b's header: the
 * threshold less what remains.
 */
export function verdictsCounted(
  header: Extract<B2Header, { kind: "count" }>,
): number {
  return CALL_VERDICT_THRESHOLD - header.remaining;
}

/**
 * 362's reading of the count: "0 of 15 verdicts counted".
 */
export function countedLine(counted: number): string {
  return countedWords(counted, CALL_VERDICT_THRESHOLD);
}
