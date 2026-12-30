import { z } from "zod";

import { ulidSchema } from "../../lib/ids";
import { seenRevisionSchema } from "../../lib/seen-revision";

import {
  distanceUnitSchema,
  GARMENT_BRAND_MAX,
  GARMENT_NAME_MAX,
  shownNameSchema,
  tempUnitSchema,
  thermalLevelSchema,
  withoutHiddenControls,
  writableAudienceSchema,
} from "../../lib/contracts";
import {
  placeStampSchema,
  profileLatitude,
  profileLongitude,
} from "../../lib/contracts/city-lookup";

/**
 * Next pressed with a city typed but never found (round 26 #12): the
 * field message says the two ways on. `calibrationInput` carries it, so
 * the server refuses an unconfirmed city as the form does.
 */
export const CITY_UNCONFIRMED = "Press Find, or clear the field to skip.";

/**
 * What O1 collects: how warm the person runs, where they run, and which units
 * they read in.
 *
 * Everything except the thermal level is optional, because a denied geolocation
 * permission must not block onboarding. A city needs its coordinates, which
 * Find gives it.
 *
 * Error copy lives here rather than in the form: one schema, run on both sides.
 */
export function calibrationInput() {
  return (
    z
      .object({
        thermalLevel: thermalLevelSchema(),
        /**
         * Find's name for the city the runner confirmed (`cityName` in
         * `modules/weather`): a label for a human, never parsed into
         * coordinates.
         */
        cityLabel: z
          .string()
          .trim()
          .min(1, { error: "Tell us where you run, or skip this." })
          .max(200)
          .optional(),
        lat: profileLatitude().optional(),
        lng: profileLongitude().optional(),
        /**
         * Find's stamp on the city (`place-stamp.ts`), handed back with it.
         */
        stamp: placeStampSchema().optional(),
        tempUnit: tempUnitSchema().optional(),
        distanceUnit: distanceUnitSchema().optional(),
      })
      // A label with no coordinates is typed text nobody found, since a found
      // city arrives with where it is. Refused here rather than in the form, so
      // the server refuses it too.
      .refine(
        ({ cityLabel, lat, lng }) =>
          cityLabel === undefined || (lat !== undefined && lng !== undefined),
        { path: ["cityLabel"], error: CITY_UNCONFIRMED },
      )
  );
}
export type Calibration = z.infer<ReturnType<typeof calibrationInput>>;

/**
 * What the units sub-page writes. Required here and optional in
 * `calibrationInput`: O1 must let someone finish on one answer, while settings
 * shows units the person already has, so an absent one would mean nothing.
 */
export const unitsInput = z.object({
  tempUnit: tempUnitSchema(),
  distanceUnit: distanceUnitSchema(),
});

/**
 * The sharing default. Its own schema because it is its own form: a save on the
 * units page cannot carry a stale sharing default, nor the other way round.
 */
export const sharingInput = z.object({
  /**
   * The audience a new entry starts at, never a lock: each entry has its own
   * choice.
   *
   * The writable subset (D-109), so nothing can make `groups` a default before
   * groups ship.
   */
  defaultAudience: writableAudienceSchema(),
});
export type UnitsChoice = z.infer<typeof unitsInput>;
export type SharingChoice = z.infer<typeof sharingInput>;

/**
 * Settings › Privacy's NEW RUNS save: the default, and the revision of it
 * the page loaded (design 321, #1403), so a late duplicate of an older
 * save writes nothing.
 */
export const saveSharingInput = sharingInput.extend({
  seenRevision: seenRevisionSchema,
});
export type SharingPress = z.infer<typeof saveSharingInput>;

/**
 * Why a PUBLIC default was refused (round 41 #86b): the first sentence of
 * the line NEW RUNS shows in the Public row's place while the profile is
 * off, which `NO_PUBLIC_DEFAULT_LINE` builds from this. Only a stale page
 * can send one, since the row is absent then.
 */
export const PUBLIC_DEFAULT_NEEDS_PROFILE =
  "Public is a choice here once your profile is public.";

/**
 * The rule a sharing default is held to on the server (D-151): `world`
 * only while the runner's profile is public. A schema rather than an `if`
 * so the refusal reaches the form as the field's own message, as every
 * other rule on it does.
 */
export const sharingDefaultRule = z
  .object({
    defaultAudience: writableAudienceSchema(),
    publicProfile: z.boolean(),
  })
  .refine(
    ({ defaultAudience, publicProfile }) =>
      defaultAudience !== "world" || publicProfile,
    { path: ["defaultAudience"], error: PUBLIC_DEFAULT_NEEDS_PROFILE },
  );

/**
 * Settings › Privacy's PUBLIC PROFILE group (round 41 #86b): one switch's
 * answer per save, since the group saves as you switch. Strict, so a save
 * of one switch can never carry the other's value.
 */
export const publicProfileInput = z.union([
  z.strictObject({
    publicProfile: z.boolean(),
    seenRevision: seenRevisionSchema,
  }),
  z.strictObject({
    publicCloset: z.boolean(),
    seenRevision: seenRevisionSchema,
  }),
]);
/**
 * One switch's press: its answer, and the revision of that switch the
 * page loaded (design 321, #1403).
 */
export type PublicProfilePress = z.infer<typeof publicProfileInput>;
export type Preferences = UnitsChoice & SharingChoice;

/**
 * What P2.5 writes. Brand required, model optional: brand alone is a true
 * answer, and the screen's caption promises it.
 */
export const nameIdentityInput = z.object({
  brand: z
    .string()
    .overwrite(withoutHiddenControls)
    .trim()
    .min(1, { error: "Which brand? That alone is enough." })
    .max(GARMENT_BRAND_MAX),
  model: z
    .string()
    .overwrite(withoutHiddenControls)
    .trim()
    .min(1)
    .max(GARMENT_NAME_MAX)
    .optional(),
});
export type NameIdentity = z.infer<typeof nameIdentityInput>;

export function nameGarmentInput() {
  return nameIdentityInput.extend({
    // A trust boundary: item ids are ULIDs, so anything else is refused.
    itemId: ulidSchema,
    // The brand and name the page showed, as stored, so the naming is held to
    // them (#1407): a late copy after a rename is refused.
    shown: shownNameSchema(),
  });
}

export const brandPrefixInput = z.object({ brand: z.string().max(60) });

/**
 * Settings › Privacy's "Count my runs in anonymous totals" (D-108 D), saved on
 * toggle. Its own schema because it is its own control: saving it carries
 * nothing else.
 */
export const countInTotalsInput = z.object({
  countInTotals: z.boolean(),
  // The revision of the switch the page loaded (design 321, #1403).
  seenRevision: seenRevisionSchema,
});
export type CountInTotalsPress = z.infer<typeof countInTotalsInput>;

/**
The switch as stored: its value, and its revision for the next press.
*/
export interface CountInTotalsState {
  countInTotals: boolean;
  revision: number;
}
