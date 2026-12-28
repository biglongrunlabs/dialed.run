import {
  entryTags,
  garmentCategorySchema,
  layerSchema,
  uiGroupSetsWarmth,
} from "../../../lib/contracts";
import { uiGroupFor } from "../groups";
import type { GarmentRecord } from "./band-signals";

/**
 * A3's "Anything specific?" chips, generated, never composed: up to two
 * garment flags, then tags by this runner's use in the band, filling to
 * five. Chosen chips stay when the verdict changes.
 *
 * 1. "Weakest" is the lowest dialed share; ties go to more runs, then to
 *    kit order.
 * 2. A garment worn fewer than twice in the band is not suggested: one bad
 *    run is not a record.
 * 3. A dialed verdict suggests only the weakest garment, in the direction it
 *    has more often been off, or none if neither.
 * 4. Before a verdict there are no suggested flags, since it sets their
 *    direction.
 * 5. Only a piece that sets warmth is suggested (`uiGroupSetsWarmth`). A
 *    guess for a dialed verdict: the ruling names only warm and cold.
 */

export type Flag = "too_much" | "not_enough";
export type EntryTag = (typeof entryTags)[number];

/**
 * The per-item flag as A3b's three choices. `"none"` rather than `""`,
 * which a radio reads as no value; the form maps it back to `undefined`.
 */
export const ITEM_FLAG_OPTIONS = ["none", "too_much", "not_enough"] as const;
export type ItemFlagChoice = (typeof ITEM_FLAG_OPTIONS)[number];

/**
 * One table for the sheet's choices and the chips' labels, so "Too much"
 * on a chip and in A3b cannot come to say two different things.
 */
export const ITEM_FLAG_LABELS: Readonly<Record<ItemFlagChoice, string>> = {
  none: "Fine",
  too_much: "Too much",
  not_enough: "Not enough",
};

export type Chip =
  | { kind: "flag"; itemId: string; name: string; flag: Flag }
  | { kind: "tag"; tag: EntryTag };

export const CHIP_COUNT = 5;

const MAX_SUGGESTED_FLAGS = 2;

const MIN_RUNS_FOR_A_RECORD = 2;

interface KitGarment {
  itemId: string;
  name: string;
  /**
   * The piece's category and layer, as the entry carries them: they say
   * which closet group it is in, and so whether it sets warmth.
   */
  category: string;
  layer: string | undefined;
}

/**
 * Whether a piece is one a warm or cold flag can be about (Round 62 ·
 * 352). A category the contract does not know is not: nothing says what
 * it is.
 */
function doesSetWarmth(garment: KitGarment): boolean {
  const category = garmentCategorySchema.safeParse(garment.category).data;
  if (category === undefined) return false;
  const layer = layerSchema.safeParse(garment.layer).data;
  return uiGroupSetsWarmth()[uiGroupFor(category, layer)];
}

interface Garment extends KitGarment {
  record: GarmentRecord;
}

function dialedShare(record: GarmentRecord): number {
  return record.dialed / record.total;
}

/**
 * Weakest first: lowest dialed share, then more runs, then kit order —
 * which `Array.prototype.sort` keeps for equal keys, being stable.
 */
function byWeakness(
  kit: readonly KitGarment[],
  records: Readonly<Record<string, GarmentRecord>>,
): Garment[] {
  // A garment with no record here — none at all, or one run's worth — has
  // no weakness to find (assumption 2), so it never reaches the sort.
  return kit
    .flatMap((garment) => {
      const record = records[garment.itemId];
      return record && record.total >= MIN_RUNS_FOR_A_RECORD
        ? { ...garment, record }
        : [];
    })
    .toSorted(
      (a, b) =>
        dialedShare(a.record) - dialedShare(b.record) ||
        b.record.total - a.record.total,
    );
}

/**
The way a garment has more often been off, or none if neither.
*/
function offDirection(record: GarmentRecord): Flag | undefined {
  if (record.warmer > record.colder) return "too_much";
  if (record.colder > record.warmer) return "not_enough";
  return undefined;
}

/**
 * The flag a warm or cold verdict suggests. Dialed has no entry here,
 * which is how it reaches its own rule below.
 */
const DIRECTION_OF: Readonly<Record<number, Flag>> = {
  [-2]: "not_enough",
  [-1]: "not_enough",
  1: "too_much",
  2: "too_much",
};

function suggestedFlags(
  verdict: number | undefined,
  candidates: readonly KitGarment[],
  records: Readonly<Record<string, GarmentRecord>>,
): Chip[] {
  if (verdict === undefined) return [];
  const weakest = byWeakness(
    candidates.filter((garment) => doesSetWarmth(garment)),
    records,
  );
  const direction = DIRECTION_OF[verdict];
  // Uncapped here: the caller caps the whole garment block, chosen chips
  // included, and a second cap would be one no input could tell apart.
  if (direction !== undefined) {
    return weakest.map((garment) => ({
      kind: "flag",
      itemId: garment.itemId,
      name: garment.name,
      flag: direction,
    }));
  }
  const [first] = weakest;
  const flag = first && offDirection(first.record);
  return first && flag
    ? [{ kind: "flag", itemId: first.itemId, name: first.name, flag }]
    : [];
}

export function suggestChips(input: {
  verdict: number | undefined;
  /**
  The kit, in its own order.
  */
  kit: readonly KitGarment[];
  /**
   * Each garment's record in this band, by item id. A garment missing from
   * it — the run has no band, say — is one with no history here.
   */
  records: Readonly<Record<string, GarmentRecord>>;
  tagUse: Readonly<Record<string, number>>;
  chosenFlags: Readonly<Record<string, Flag>>;
  chosenTags: ReadonlySet<string>;
}): Chip[] {
  // Chosen chips come first and stay put whatever the verdict does —
  // "chosen chips stay". Kit order for garments, canonical order for tags.
  const chosenFlagChips: Chip[] = input.kit.flatMap((garment) => {
    const flag = input.chosenFlags[garment.itemId];
    return flag
      ? { kind: "flag", itemId: garment.itemId, name: garment.name, flag }
      : [];
  });
  const chosenTagChips: Chip[] = entryTags
    .filter((tag) => input.chosenTags.has(tag))
    .map((tag) => ({ kind: "tag", tag }));

  const flagged = new Set(Object.keys(input.chosenFlags));
  const flagSuggestions = suggestedFlags(
    input.verdict,
    input.kit.filter((garment) => !flagged.has(garment.itemId)),
    input.records,
  ).slice(0, Math.max(0, MAX_SUGGESTED_FLAGS - chosenFlagChips.length));

  const flagBlock = [...chosenFlagChips, ...flagSuggestions];
  const room = CHIP_COUNT - flagBlock.length - chosenTagChips.length;
  const tagSuggestions: Chip[] = entryTags
    .filter((tag) => !input.chosenTags.has(tag))
    .toSorted((a, b) => (input.tagUse[b] ?? 0) - (input.tagUse[a] ?? 0))
    .slice(0, Math.max(0, room))
    .map((tag) => ({ kind: "tag", tag }));

  return [...flagBlock, ...chosenTagChips, ...tagSuggestions];
}

/**
 * What a chip says: "Gloves too much", or a tag in words. Normal case —
 * the chip's mono step uppercases it in CSS, so the accessible name stays
 * readable rather than being spelled out letter by letter.
 */
export function chipLabel(chip: Chip): string {
  return chip.kind === "flag"
    ? `${chip.name} ${ITEM_FLAG_LABELS[chip.flag].toLowerCase()}`
    : tagLabel(chip.tag);
}

/**
A tag in words — "cold first mile" — for the chips, A3b's list and the entry page.
*/
export function tagLabel(tag: EntryTag): string {
  return tag.replaceAll("_", " ");
}
