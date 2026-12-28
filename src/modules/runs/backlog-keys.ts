import { verdictScale, type VerdictValue } from "../../lib/contracts";

/**
 * The backlog's keyboard as a pure function, so a test can reach the key
 * map without a rendered grid and a focused row. Tab is not here: it is the
 * browser's, and the outfit cell holds real links.
 */
export type BacklogAction =
  | { kind: "move"; by: number }
  | { kind: "verdict"; slot: VerdictSlot }
  | { kind: "save" };

/**
 * One key and the verdict it sets, with the word the scale gives it.
 *
 * The label travels with the action so the table can announce what it
 * just did without looking the value back up — a lookup whose miss arm no
 * input can reach, which is a mutant nothing can kill.
 */
export interface VerdictSlot {
  key: string;
  value: VerdictValue;
  label: string;
}

/**
 * `1`–`5` in the order T2 draws the scale, coldest first, derived from
 * `verdictScale` so there is no second list to drift.
 *
 * **The digits are shortcuts, never labels** (no numeric scores in the UI):
 * a row draws `label`, and only the legend shows the digits. Skip is `↓`, a
 * key and not a slot.
 */
export const verdictKeys: readonly VerdictSlot[] = verdictScale.map(
  (entry, index) => ({
    key: String(index + 1),
    value: entry.value,
    label: entry.label,
  }),
);

const VERDICT_KEYS: ReadonlyMap<string, VerdictSlot> = new Map(
  verdictKeys.map((slot) => [slot.key, slot]),
);

/**
 * What this key does, or nothing when the table does not claim it.
 *
 * Returning `undefined` rather than a no-op action is what lets the
 * handler decide whether to call `preventDefault` — a key the table does
 * not claim has to stay the browser's, or Tab stops reaching the outfit
 * cell that the same contract sentence requires.
 */
export function actionForKey(key: string): BacklogAction | undefined {
  if (key === "ArrowDown") return { kind: "move", by: 1 };
  if (key === "ArrowUp") return { kind: "move", by: -1 };
  if (key === "Enter") return { kind: "save" };
  const slot = VERDICT_KEYS.get(key);
  return slot === undefined ? undefined : { kind: "verdict", slot };
}

/**
 * The row `by` steps from `from`, clamped to the table: wrapping from the
 * last row to the first would lose the runner's place in the list.
 */
export function rowAfterMove(from: number, by: number, count: number): number {
  return Math.min(Math.max(from + by, 0), Math.max(count - 1, 0));
}
