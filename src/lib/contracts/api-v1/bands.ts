/**
 * The feels-like bands the read API names: `/v1/bands`' list, and the id a
 * run's `band` carries. Read from `bandFloorC` and `bandLabel`, so the API
 * cannot name a band the app does not count in. The list runs wider than the
 * Set conditions sheet's, because an observed feels-like is not held to
 * those; a reading outside it has no band.
 *
 * A contract between deploys: within `/v1/` a band's id is never renamed or
 * repurposed. Built on call, not at module load.
 */
import { z } from "zod";

import { type ApiTokenScope } from "../api-tokens";
import { tempUnitSchema } from "../profile";
import { bandFloorC, bandLabel } from "../temperature";
import { apiNull } from "./reads";

/**
The coldest feels-like the list holds, and the first it does not, in °C.
*/
const BANDS_FROM_C = -60;
const BANDS_TO_C = 60;

/**
A band's id at its longest: `-60--55c`.
*/
const BAND_ID_MAX = 8;

/**
A band's label at its longest: `−76–−67°`.
*/
const BAND_LABEL_MAX = 8;

const GUIDE_URL_MAX = 200;

export interface ApiBand {
  readonly id: string;
  readonly floorC: number;
  readonly ceilingC: number;
  readonly labelC: string;
  readonly labelF: string;
  readonly guidePublished: boolean;
  readonly guideUrl: string | null;
}

/**
 * Every band's floor, then the first past the last band: each band's ceiling
 * is the next one's floor.
 */
function floors(): readonly number[] {
  const found = new Set<number>();
  for (let degree = BANDS_FROM_C; degree <= BANDS_TO_C; degree += 1) {
    found.add(bandFloorC(degree));
  }
  return [...found];
}

/**
`0-5c`, `-5-0c`, `-20--15c`: the band from `floorC` to `ceilingC`.
*/
function idOf(floorC: number, ceilingC: number): string {
  // measures-door -- the band's wire id, in stored Celsius, not a measure on a page
  return `${String(floorC)}-${String(ceilingC)}c`;
}

/**
 * `/v1/bands`' list, coldest first. No guide exists yet, so every band
 * is unpublished and has no address.
 */
export function apiBands(): readonly ApiBand[] {
  const steps = floors();
  const unit = tempUnitSchema().enum;
  return steps.slice(0, -1).map((floorC, index) => {
    const ceilingC = Number(steps[index + 1]);
    return {
      id: idOf(floorC, ceilingC),
      floorC,
      ceilingC,
      // measures-door -- an API field's label, not a measure on a page
      labelC: bandLabel(floorC, unit.c),
      // measures-door -- an API field's label, not a measure on a page
      labelF: bandLabel(floorC, unit.f),
      guidePublished: false,
      guideUrl: apiNull(),
    };
  });
}

/**
 * The id of the band a feels-like falls in, or nothing for one outside
 * the list.
 */
export function bandIdAt(feelsLikeC: number): string | undefined {
  const floorC = bandFloorC(feelsLikeC);
  return apiBands().find((band) => band.floorC === floorC)?.id;
}

/**
 * A band's id by its shape, not by whether the list holds it.
 */
export function bandIdSchema() {
  return z
    .string()
    .max(BAND_ID_MAX)
    .regex(/^-?\d{1,2}--?\d{1,2}c$/u);
}

function bandShape() {
  return {
    id: bandIdSchema(),
    floorC: z.number().int().min(BANDS_FROM_C).max(BANDS_TO_C),
    ceilingC: z.number().int().min(BANDS_FROM_C).max(BANDS_TO_C),
    labelC: z.string().max(BAND_LABEL_MAX),
    labelF: z.string().max(BAND_LABEL_MAX),
    guidePublished: z.boolean(),
    guideUrl: z.url().max(GUIDE_URL_MAX).nullable(),
  };
}

/**
 * `/v1/bands`: every band, coldest first, by scope. The same list for
 * every token; the scope is the envelope's.
 */
export function bandsSchemas() {
  const list = <S extends ApiTokenScope>(scope: S) => {
    const band = z.strictObject(bandShape());
    return z.strictObject({
      data: z.array(band).max(BANDS_TO_C - BANDS_FROM_C),
      scope: z.literal(scope),
    });
  };
  return {
    everything: list("everything"),
    shared_and_public: list("shared_and_public"),
  } satisfies Record<ApiTokenScope, z.ZodType>;
}
