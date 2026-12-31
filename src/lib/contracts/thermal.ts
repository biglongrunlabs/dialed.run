import type { z } from "zod";

import type { garmentSchema, layerSchema, weightSchema } from "./garments";

type Category = z.infer<typeof garmentSchema>["category"];
type Layer = z.infer<typeof layerSchema>;
type Weight = z.infer<typeof weightSchema>;

export interface TempRange {
  /**
  Absent when nothing warmer exists to switch into.
  */
  lowC?: number | undefined;
  /**
  Absent when nothing lighter exists to switch into.
  */
  highC?: number | undefined;
}

/**
 * A table entry, which always has both ends — the open-ended cases are a
 * property of the *answer*, decided in `estimateTempRange`, not of the
 * underlying band. Typing it separately from `TempRange` is what lets the
 * code below read `range.lowC` without a null check that can never fail.
 */
interface Band {
  lowC: number;
  highC: number;
}

function f(lowF: number, highF: number): Band {
  return {
    lowC: Math.round(((lowF - 32) * 5) / 9),
    highC: Math.round(((highF - 32) * 5) / 9),
  };
}

/**
 * Hand-built thermal defaults: the attribute-derived guess per category ×
 * weight, with outer-layer variants for top and bottom.
 *
 * **Written in Fahrenheit, converted once at load.** Every value that leaves
 * this file is °C. The literals are °F because they are judgements about how
 * warm a garment feels, and the owner who reviews them thinks in °F.
 */
// A rhyme, not a clone: this table and BOTTOM_RANGES below have the same
// shape because every garment has a weight, and different numbers because a
// jacket and a pair of tights do not feel the same. Merging them would be
// merging the physics.
// fallow-ignore-next-line code-duplication -- same shape, different physics
const BODY_RANGES: Record<"regular" | "outer", Record<Weight, Band>> = {
  regular: {
    light: f(55, 79),
    mid: f(39, 59),
    heavy: f(19, 46),
  },
  outer: {
    light: f(43, 61),
    mid: f(25, 50),
    heavy: f(0, 36),
  },
};

/**
 * Written out rather than inlined, so its equivalence directive has a
 * statement to attach to — inside an object literal a `disable next-line`
 * binds to nothing.
 *
 * Equivalent under mutation, and unobservable on purpose: a heavy *outer*
 * layer has no lower bound (nothing goes over it), so `estimateTempRange`
 * drops this floor before returning and no input can distinguish -4 from
 * +4. The number stays because a reviewer reads these tables in Fahrenheit
 * and a blank would read as an omission rather than a decision.
 */
// Stryker disable next-line UnaryOperator
const HEAVY_OUTER_BOTTOM_FLOOR_F = -4;

const BOTTOM_RANGES: Record<"regular" | "outer", Record<Weight, Band>> = {
  regular: {
    light: f(50, 86),
    mid: f(28, 54),
    heavy: f(5, 39),
  },
  outer: {
    light: f(36, 54),
    mid: f(18, 43),
    heavy: f(HEAVY_OUTER_BOTTOM_FLOOR_F, 32),
  },
};

const ACCESSORY_RANGES: Partial<Record<Category, Record<Weight, Band>>> = {
  headwear: {
    light: f(39, 57),
    mid: f(21, 43),
    heavy: f(-4, 28),
  },
  neckwear: {
    light: f(32, 50),
    mid: f(14, 39),
    heavy: f(-8, 25),
  },
  gloves: {
    light: f(36, 54),
    mid: f(18, 41),
    heavy: f(-8, 23),
  },
  socks: {
    light: f(46, 86),
    mid: f(25, 54),
    heavy: f(0, 39),
  },
};

/**
Wind-resistant fabric blocks chill: the band extends downward.
*/
const WIND_LOW_EXTENSION_C = 3;

export interface ThermalInput {
  category: Category;
  layer?: Layer | undefined;
  weight?: Weight | undefined;
  windResistant?: boolean | undefined;
}

/**
 * Categories you always wear one of. There is no lighter option than a
 * light top — you are still wearing a top at 95°F — so the lightest weight
 * in these has no upper bound. An optional layer is different: above its
 * range you take the jacket off, and "no jacket" is a real choice.
 */
const ALWAYS_WORN: ReadonlySet<Category> = new Set<Category>([
  "top",
  "bottom",
  "socks",
]);

/**
 * The attribute-derived temp band, or undefined when the attributes cannot
 * support a guess (no weight; shoes/accessories carry no thermal signal).
 *
 * **Open-ended at the ends of the scale**, because a bound means "past
 * here, switch to something else" and at the extremes there is nothing to
 * switch to:
 *
 * - the lightest weight of a category you always wear one of has no upper
 *   bound — above a light top's old 79°F ceiling, the answer was still a
 *   light top;
 * - the heaviest *outer* layer has no lower bound, since nothing goes over
 *   it. A heavy base layer keeps its lower bound, because the answer below
 *   it is to add an outer layer rather than a warmer base.
 *
 * Only the middle of the scale is genuinely bounded both ways.
 */
export function estimateTempRange(input: ThermalInput): TempRange | undefined {
  // Equivalent under mutation, and kept anyway. Removing it changes no
  // behaviour: an undefined weight indexes every table to `undefined` and
  // the `range === undefined` guard below returns the same thing. It is
  // load-bearing for the *compiler* — without it `input.weight` is
  // `Weight | undefined` and cannot index `Record<Weight, Band>`.
  // Stryker disable next-line ConditionalExpression
  if (input.weight === undefined) return undefined;
  const isOuter = input.layer === "outer";
  let range: Band | undefined;
  if (input.category === "top" || input.category === "bottom") {
    const table = input.category === "top" ? BODY_RANGES : BOTTOM_RANGES;
    range = table[isOuter ? "outer" : "regular"][input.weight];
  } else {
    range = ACCESSORY_RANGES[input.category]?.[input.weight];
  }
  if (range === undefined) return undefined;

  const hasOpenHigh =
    input.weight === "light" && !isOuter && ALWAYS_WORN.has(input.category);
  const hasOpenLow = isOuter && input.weight === "heavy";

  const lowC = input.windResistant
    ? range.lowC - WIND_LOW_EXTENSION_C
    : range.lowC;
  return {
    ...(!hasOpenLow && { lowC }),
    ...(!hasOpenHigh && { highC: range.highC }),
  };
}
