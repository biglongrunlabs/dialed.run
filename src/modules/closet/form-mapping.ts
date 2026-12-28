/**
 * What Edit opens F with, from a stored item: its values, its placeholders
 * and its link's error. The other direction, form to `Garment`, is
 * `form-schema.ts`.
 */
import { productLinkProblem } from "../../lib/contracts";
import type { FieldErrors } from "../../ui";

import type { GarmentFormValues } from "./form-schema";
import type { LinkDetail } from "./garment-link";
import { DENIED_LINK } from "./link-copy";
import type { EffectiveAttributes, WardrobeItemRow } from "./service";

/**
 * Edit's form, pre-filled from a stored item.
 *
 * **Weight and fabric are the runner's own** (round 43 #94): a value the
 * product lent is the field's placeholder (`productPlaceholders`), not
 * filled in, so saving an Edit does not copy it onto the garment, and
 * clearing a field goes back to the product's. The two toggles start from
 * what E shows, since a checkbox has no placeholder.
 */
export function formValuesFromItem(
  item: WardrobeItemRow,
  effective: EffectiveAttributes,
): GarmentFormValues {
  return {
    brand: item.brand ?? "",
    name: item.name,
    category: item.category,
    type: item.type ?? "",
    size: item.size ?? "",
    color: item.color ?? "",
    colorName: item.colorName ?? "",
    colorHex: item.colorHex ?? "",
    visibilityLevel: item.visibilityLevel ?? "",
    productUrl: item.productUrl ?? "",
    gender: item.gender ?? "",
    layer: item.layer ?? "",
    weight: item.weight ?? "",
    fabric: item.fabric ?? "",
    windResistant: effective.windResistant ?? false,
    waterResistant: effective.waterResistant ?? false,
  };
}

/**
 * What the product lends where the runner left a field empty: Edit's
 * placeholders for weight and fabric (round 43 #94). Partial, so a form
 * with nothing stored lends `{}` rather than a pair of `undefined`s.
 */
export type ProductPlaceholders = Readonly<
  Partial<Pick<EffectiveAttributes, "weight" | "fabric">>
>;

export function productPlaceholders(
  item: WardrobeItemRow,
  effective: EffectiveAttributes,
): ProductPlaceholders {
  return {
    weight: item.weight === null ? effective.weight : undefined,
    fabric: item.fabric === null ? effective.fabric : undefined,
  };
}

/**
 * Edit's opening error for a stored link it will not show (round 43 #93,
 * state 5): denied since it was saved, or stored on a scheme the contract
 * refuses.
 * `linkDetail.link` is closet's one read of it, so a link that read lets
 * through opens clean.
 */
export function storedLinkErrors(
  item: WardrobeItemRow,
  linkDetail: LinkDetail,
): FieldErrors {
  return item.productUrl === null || linkDetail.link !== undefined
    ? {}
    : { productUrl: productLinkProblem(item.productUrl) ?? DENIED_LINK };
}
