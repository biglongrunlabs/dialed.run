/**
 * The feed server functions' input contracts, kept out of `functions.ts`.
 *
 * That file imports `createServerFn`, so nothing in it can be imported by
 * a test or reached by mutation testing (R-41). A zod schema is a trust
 * boundary and belongs where it can be exercised, which is here.
 */
import { z } from "zod";

import {
  effortSchema,
  entryTagSchema,
  itemFlagSchema,
  latitudeSchema,
  longitudeSchema,
  verdictSchema,
  writableAudienceSchema,
} from "../../lib/contracts";
import { rowIdSchema, ulidSchema } from "../../lib/ids";
import { celsius, LAST_SECOND } from "../../lib/sized";
import { allowedPhotoTypes } from "../../lib/photo-constraints";
import { seenRevisionSchema, seenTimeSchema } from "../../lib/seen-revision";

/**
 * The most pieces a kit holds: the picker's cap, and so the most item
 * flags a verdict can name (SA-M17).
 */
export const MAX_KIT_ITEMS = 40;

/**
 * The picker's selection. Capped because it reaches an ownership read and
 * an insert; a kit is a handful of pieces, not a wardrobe.
 */
export const attachKitInput = z.object({
  runId: ulidSchema,
  itemIds: z
    .array(ulidSchema)
    .max(MAX_KIT_ITEMS, `Pick ${String(MAX_KIT_ITEMS)} pieces or fewer.`),
  // Law 8b's, minted when A2 mounts (design 321, #1404). Its row outlives
  // the entry, so a late duplicate after a Retract makes nothing.
  idempotencyKey: ulidSchema,
});

/**
 * Change pieces (Round 65 · 380, #1258): the entry, and the kit it is to
 * hold from now on, whole. Round 20's rule holds here as on A2 — there
 * has to be a piece — and its sentence is here, in the schema, where A2's
 * `kitChoice` reads it too, so the screen and the server refuse alike.
 */
export const changePiecesInput = z.object({
  entryId: ulidSchema,
  itemIds: attachKitInput.shape.itemIds.min(1, "Pick at least one piece."),
  seenRevision: seenRevisionSchema,
});

export const piecesEntryInput = changePiecesInput.pick({ entryId: true });

export function coordinatesInput() {
  return z.object({
    lat: latitudeSchema(),
    lng: longitudeSchema(),
  });
}

export const itemFlagInput = z.object({
  itemId: ulidSchema,
  flag: itemFlagSchema().optional(),
});

/**
 * The whole A3 submission. A verdict is per-run, one integer −2..+2 (0 =
 * dialed); the per-item signal is the `flag`, which has a direction and no
 * magnitude. A magnitude per garment is an open question (R-95).
 */
export const submitVerdictInput = z.object({
  entryId: ulidSchema,
  verdict: verdictSchema(),
  // The writable subset, so nothing can store `groups` before groups ship
  // (D-109, design 131).
  audience: writableAudienceSchema(),
  // No `caption`: the kit caption is cut for v1 (D-167). The column
  // stays, and an input that still sends one has it stripped here.
  tags: z.array(entryTagSchema()).max(entryTagSchema().options.length),
  itemFlags: z.array(itemFlagInput).max(MAX_KIT_ITEMS),
  // Sent only when the runner tapped an effort (G5): the run already holds
  // the watch's prefill, so a tap is the only change there is to save.
  effort: effortSchema().optional(),
  // The entry's revision as A3 loaded it (design 321, #1404): the save
  // lands only on that revision, so a late duplicate of an older save
  // cannot re-share a kit made PRIVATE since, or revert its verdict.
  seenRevision: seenRevisionSchema,
});

/**
 * One row of the verdict backlog: A2 and A3 laid flat, so its fields are read
 * from their schemas and a change to either reaches the table.
 */
export const saveBacklogRowInput = z.object({
  runId: attachKitInput.shape.runId,
  itemIds: attachKitInput.shape.itemIds,
  verdict: submitVerdictInput.shape.verdict,
  // The row's own key (law 8b, design 321): it makes the entry, and a late
  // duplicate after a Retract makes nothing.
  idempotencyKey: attachKitInput.shape.idempotencyKey,
});

/**
 * A backlog row over a kit its run already has: the verdict alone, held
 * to the entry's revision as the table loaded it (design 321, #1404), so
 * a late duplicate cannot revert a verdict changed since.
 */
export const judgeBacklogKitInput = z.object({
  entryId: ulidSchema,
  verdict: submitVerdictInput.shape.verdict,
  seenRevision: submitVerdictInput.shape.seenRevision,
});

export const bandCountsInput = z.object({
  bandFloorC: celsius(),
  excludeEntryId: ulidSchema.optional(),
});

export const bandSignalsInput = z.object({
  bandFloorC: celsius(),
  entryId: ulidSchema,
});

export const itemBandStatInput = z.object({
  itemId: ulidSchema,
  bandFloorC: celsius(),
});

export const entryIdInput = z.object({ entryId: ulidSchema });

/**
 * `/kit/<id>`'s path segment, whatever it is: a segment that is not an id is
 * a kit that never existed, and must answer as one (round 41 #86f) rather
 * than as a refused input. A path too long to be one is read as no id at
 * all, so it is a kit that never existed too, never an error page.
 */
export const publicKitInput = z.object({
  entryId: z.string().max(200).catch(""),
});

/**
 * `/@handle`'s segment, whatever it is, and whether the page lists every
 * kit: a segment that is not a handle is a profile that is not public
 * (round 41 #86f), never a refused input, and one too long to be a handle
 * is read as none at all.
 */
export const publicProfileInput = z.object({
  handle: z.string().max(60).catch(""),
  all: z.boolean().optional().catch(undefined),
});

/**
 * `/@handle`'s search: `?all=true` lists every kit ("Show {N} more", round
 * 41 #86d); anything else is the first three. A link, not a script, so
 * each list is its own URL for the edge to keep.
 */
export const publicProfileSearch = z.object({
  all: z.literal(true).optional().catch(undefined),
});

/**
 * Useful, as the state the viewer wants — never "flip it" (law 8b): a
 * repeat of the same request leaves the same state.
 */
export const usefulInput = entryIdInput.extend({ useful: z.boolean() });

/**
 * A runner, by the id sign-up gave them: Better Auth's, so not a ULID
 * (#2144).
 */
export const userIdInput = z.object({ userId: rowIdSchema });

/**
 * Unfollow: the runner, and when they were followed as the page showed it,
 * so a late duplicate after a second follow is refused (#1831).
 */
export const unfollowInput = userIdInput.extend({
  followedAt: seenTimeSchema,
});

export const feedInput = z.object({
  cursor: z
    .object({ createdAt: z.number().int().lte(LAST_SECOND), id: rowIdSchema })
    .optional(),
});

export const searchInput = z.object({ prefix: z.string().max(60) });

/**
H's segment (`/feed/u/<handle>`), as typed — a handle as a person wrote it, which is
what a search prefix is too, so it takes the same cap. Shape is
`lookUpHandle`'s to judge (a handle the rule refuses is one nobody holds),
so this only bounds what a URL can make the server read.
*/
export const handleInput = z.object({ handle: searchInput.shape.prefix });

export const uploadPhotoFields = z.object({
  entryId: ulidSchema,
  contentType: z.enum(allowedPhotoTypes),
  // A multipart field, so it arrives as a string like every other one.
  // Law 8b's, minted when the photo is picked; its row outlives the photo
  // (design 321, #1404).
  idempotencyKey: ulidSchema,
});
