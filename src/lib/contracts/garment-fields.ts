/**
 * Which attributes each garment category admits, read from
 * `garmentSchema`'s options and never hand-written: a second copy lets the
 * form render an input whose value the mapper throws away, with no type
 * error.
 */
import { garmentSchema, garmentTypesByCategory } from "./garments";

export type GarmentCategory = ReturnType<
  (typeof garmentSchema)["parse"]
>["category"];

/**
Attribute keys that vary by category (identity fields are on every one).
*/
export const garmentAttributeKeys = [
  "layer",
  "weight",
  "fabric",
  "windResistant",
  "waterResistant",
] as const;
export type GarmentAttributeKey = (typeof garmentAttributeKeys)[number];

function attributesFor(option: {
  shape: Record<string, unknown>;
}): ReadonlySet<GarmentAttributeKey> {
  return new Set(
    garmentAttributeKeys.filter((key) => Object.hasOwn(option.shape, key)),
  );
}

/**
 * Category -> the attribute keys that category's variant actually declares,
 * in `garmentSchema` declaration order (which is the order the form renders
 * categories in, so it needs no second list either).
 */
export const garmentFieldSpec: ReadonlyMap<
  GarmentCategory,
  ReadonlySet<GarmentAttributeKey>
> = new Map(
  garmentSchema.options.map((option) => [
    option.shape.category.value,
    attributesFor(option),
  ]),
);

/**
Categories in schema order.
*/
export const garmentCategoriesInOrder: readonly GarmentCategory[] =
  garmentSchema.options.map((option) => option.shape.category.value);

/**
 * True when `category` accepts `key`. The form uses this to decide whether
 * to render an input, and the form-to-garment mapper uses the same call to
 * decide whether to carry the value — so the two can no longer disagree.
 */
export function hasGarmentAttribute(
  category: GarmentCategory,
  key: GarmentAttributeKey,
): boolean {
  return garmentFieldSpec.get(category)?.has(key) ?? false;
}

/**
 * The types a category admits, in declaration order. Typed as
 * `readonly GarmentType[]` so the per-category tuples widen to one
 * comparable type.
 */
export type GarmentType =
  (typeof garmentTypesByCategory)[GarmentCategory][number];

export function garmentTypesFor(
  category: GarmentCategory,
): readonly GarmentType[] {
  return garmentTypesByCategory[category];
}

/**
 * Every garment type, in category order. Not deduplicated: no type belongs
 * to two categories, and `test/garment-fields.test.ts` pins that.
 */
export const allGarmentTypes: readonly GarmentType[] =
  garmentCategoriesInOrder.flatMap((category) => garmentTypesFor(category));

/**
 * Each type as a sentence says it, in lower case: the contract's own name
 * split at its capitals, so a new type has a word the day it is added.
 * `halfZip` is the one the split cannot spell. A guess until design words
 * every type: F's TYPE chip for `longSleeve` says "L/S crew".
 */
export function garmentTypeWord(type: GarmentType): string {
  return type === "halfZip"
    ? "half-zip"
    : type.replaceAll(/[A-Z]/gu, (capital) => ` ${capital.toLowerCase()}`);
}

/**
 * A stored type, read back as the contract's: anything else (none, or a
 * value the contract no longer has) is no type.
 */
export function garmentTypeOf(stored: string | null): GarmentType | undefined {
  return allGarmentTypes.find((type) => type === stored);
}
