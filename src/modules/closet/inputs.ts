/**
 * The closet server functions' input contracts, kept out of `functions.ts`.
 *
 * That file imports `createServerFn`, so nothing in it can be imported by a
 * test or reached by mutation testing (R-41). A zod schema is a trust
 * boundary and belongs where it can be exercised, which is here.
 */
import { z } from "zod";

import {
  garmentCategories,
  garmentSchema,
  performanceBucketSchema,
  tempUnitSchema,
  uiGroups,
  verdictCoverages,
  type TempUnit,
  type UiGroup,
  type VerdictCoverage,
} from "../../lib/contracts";
import {
  allGarmentTypes,
  type GarmentType,
} from "../../lib/contracts/garment-fields";
import { unitToC } from "../../lib/contracts/temperature";
import { ulidSchema } from "../../lib/ids";
import { celsius } from "../../lib/sized";

export const closetFiltersInput = z.object({
  category: z.enum(garmentCategories).optional(),
  minTempC: celsius().optional(),
  maxTempC: celsius().optional(),
  windResistant: z.boolean().optional(),
  waterResistant: z.boolean().optional(),
  performance: performanceBucketSchema.optional(),
  includeRetired: z.boolean().optional(),
});

export const itemIdInput = z.object({ itemId: ulidSchema });

/**
 * Remove photo, held to the photo the page showed (#1407, design 325):
 * its stored key, which names the version. A late copy after a Replace
 * would otherwise take the new photo off.
 */
export const photoRemovalInput = itemIdInput.extend({
  photoKey: z.string().min(1).max(200),
});

/**
 * F's rail card, read for the add form (nothing) or for one piece's edit
 * form, which leaves that piece out of its own card (Round 54 · 168.2).
 */
export const nearbyInput = z
  .object({ exceptItemId: ulidSchema.optional() })
  .optional();

/**
 * Screen C's search.
 *
 * - `retired=true` opens with retired pieces shown (set after a retire).
 * - `from` and `to` are Celsius, the one unit the URL holds, so a link means
 *   the same thing whoever's unit wrote it.
 * - `sort=dialed` is MOST DIALED (R-185); without it, group order.
 * - `type` is read only beside the `group` it narrows.
 * - `lowest`, `highest` and `unit` are only ever *read*: WORKS AT works
 *   before hydration as a plain GET form, which cannot convert what the
 *   runner typed, so the conversion happens here.
 * - **It has to be idempotent.** The router runs it again over a search that
 *   holds the raw fields beside the Celsius it made, so an end is read from
 *   what was typed when that is there, never converted from its own output.
 *
 * Anything unreadable is dropped field by field, so a hand-edited URL still
 * opens the closet. A span whose ends are the wrong way round loses both.
 *
 * **A deleted garment's name is not in here**: it rides history state
 * (`deletedGarment`), which only the app can write. As a search param,
 * "{name} deleted." is a sentence a crafted link could put on screen.
 */
export interface ClosetSearch {
  retired?: true | undefined;
  group?: UiGroup | undefined;
  coverage?: VerdictCoverage | undefined;
  from?: number | undefined;
  to?: number | undefined;
  sort?: ClosetSort | undefined;
  type?: GarmentType | undefined;
}

/**
The orders the grid offers besides its own: board C's SORT: MOST DIALED.
*/
export const closetSorts = ["dialed"] as const;
export type ClosetSort = (typeof closetSorts)[number];

const groupParam = z.enum(uiGroups);
const sortParam = z.enum(closetSorts);
const typeParam = z.enum(allGarmentTypes);
const coverageParam = z.enum(verdictCoverages);
/**
 * An end of the range, as typed in either unit or as the search holds it
 * in Celsius: between -150 and 150 either way, so what it comes to is a
 * temperature `closetFiltersInput` takes.
 */
const degreesParam = celsius();

/**
An end, in Celsius: as typed into the form, in its unit, or else as the search already holds it.
*/
function endC(
  typed: unknown,
  held: unknown,
  unit: TempUnit,
): number | undefined {
  const fromForm = degreesParam.safeParse(typed);
  if (fromForm.success) return unitToC(fromForm.data, unit);
  const fromSearch = degreesParam.safeParse(held);
  return fromSearch.success ? fromSearch.data : undefined;
}

export function closetSearch(search: Record<string, unknown>): ClosetSearch {
  const unit = tempUnitSchema().catch("c").parse(search.unit);
  const group = groupParam.safeParse(search.group);
  const coverage = coverageParam.safeParse(search.coverage);
  const sort = sortParam.safeParse(search.sort);
  const type = typeParam.safeParse(search.type);
  const from = endC(search.lowest, search.from, unit);
  const to = endC(search.highest, search.to, unit);
  // An open end is no end: nothing is colder than it, or warmer.
  const isBackwards = (from ?? -Infinity) > (to ?? Infinity);
  return {
    ...(search.retired === true && { retired: true }),
    ...(group.success && { group: group.data }),
    ...(coverage.success && { coverage: coverage.data }),
    ...(from !== undefined && !isBackwards && { from }),
    ...(to !== undefined && !isBackwards && { to }),
    ...(sort.success && { sort: sort.data }),
    ...(group.success && type.success && { type: type.data }),
  };
}

/**
 * The garment plus the key that identifies *this* submission of it. The key
 * is a property of the request, so it is not a field on `garmentSchema`.
 */
export const newItemInput = z.object({
  garment: garmentSchema,
  // Minted as F's add mounts (`AddPiece`), so every save from it is one add.
  idempotencyKey: ulidSchema,
});

export const updateItemInput = z.object({
  itemId: ulidSchema,
  garment: garmentSchema,
});

/**
 * A garment photo's fields. Multipart, so each arrives as a string. The key
 * is law 8b's, resent by Try again.
 */
export const garmentPhotoFields = z.object({
  itemId: ulidSchema,
  idempotencyKey: ulidSchema,
});

export function garmentPhotoFrom(
  data: unknown,
): z.infer<typeof garmentPhotoFields> & { form: FormData } {
  const form = requireFormData(data);
  const fields = garmentPhotoFields.parse({
    itemId: form.get("itemId"),
    idempotencyKey: form.get("idempotencyKey") ?? undefined,
  });
  return { ...fields, form };
}

/**
 * The multipart body, refused early if it is not one. Here so a test can
 * reach the throw.
 */
export function requireFormData(data: unknown): FormData {
  if (!(data instanceof FormData)) {
    throw new TypeError("Expected multipart form data.");
  }
  return data;
}
