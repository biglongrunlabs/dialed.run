/**
 * Entry photos in R2 (design doc "Photos"): ≤4/entry, jpeg/png/webp
 * ≤10MB, key convention `entries/{userId}/{entryId}/{photoId}` — copies
 * lane 101's convention, doesn't import it (that module doesn't exist on
 * this branch yet). Originals only for now; derived sizes follow 101's
 * photon-wasm benchmark rather than duplicating a wasm pipeline here.
 */
import { and, eq, exists, notExists, or, sql } from "drizzle-orm";

import {
  entryPhotos,
  idempotencyKeys,
  outfitEntries,
} from "../../../db/schema-core";
import { coreDb, env, primaryCoreDb } from "../../../env";
import type { PrimaryCoreDb } from "../../../env";
import { doesConditionHold } from "../../../lib/sql/condition";
import { NotFoundError } from "../../../lib/errors";
import { newUlid } from "../../../lib/ids";
import { columnQuery, firstColumnWhere } from "../../../lib/sql/keyed-read";
import { nowSeconds } from "../../../lib/now";
import {
  kitPhotosFull,
  photoLimitReached,
  photosStillHeld,
  photoTooLarge,
  photoTypeRefused,
  isAllowedPhotoType,
  maxPhotoBytes,
  maxPhotosPerEntry,
} from "../../../lib/photo-constraints";
import {
  decodedOr,
  unreadablePhotoRefusal,
  withReleased,
} from "../../../lib/photo-pipeline";
import {
  headerRefusal,
  PhotoRefusedError,
  type UploadRefusal,
} from "../../../lib/photo-refusal";
import { fingerprintOf } from "../../../lib/photo-fingerprint";
import type { z } from "zod";

import { uploadPhotoFields } from "../inputs";
import { keyRow, keyedTarget } from "../../ops/create-keys";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { ownEntry } from "./entries";
import {
  entryPhotoRoot,
  quarantineRoot,
  entryPhotoIdOf,
  entryPhotoKeyFor,
} from "../../../lib/entry-photo-key";
import { GARMENT_PHOTO_ROOT } from "../../../lib/garment-photo-key";
import type { TaggedScope } from "../../../lib/cache-tags";
import { claimLimit } from "../../ops/limits";
import { syncPublicPhotosLater } from "../../ops/public-web";
import { captureException } from "../../ops/sentry";
import { filePartFrom } from "../../../lib/file-part";
import type { FilePartProblem } from "../../../lib/file-part";
import {
  photoItsAuthorSees,
  isAdmin,
  publicPhoto,
  publiclyVisibleEntry,
} from "../../safety/rules";
import { screeningHoldNotice } from "../../safety/notices";
import {
  enqueueForReview,
  isHeldAsRemovedCopy,
  photosHeldBelowLimit,
} from "../../safety/review";
import {
  classifierFromEnv,
  screenPhoto,
  type Classify,
} from "../../safety/screening";

export const MAX_PHOTOS_PER_ENTRY = maxPhotosPerEntry;

function db() {
  return coreDb();
}

export class InvalidPhotoError extends PhotoRefusedError {}

function kitIsFull(): InvalidPhotoError {
  return new InvalidPhotoError(kitPhotosFull(), { reason: "kit-full" });
}

export interface UploadPhotoInput {
  userId: string;
  entryId: string;
  contentType: string;
  bytes: ArrayBuffer;
  /**
   * Law 8b's, minted when the photo is picked. Its row (`idempotency_keys`)
   * outlives the photo (design 321, #1404), so a repeat after Delete photo
   * finds it and puts nothing back.
   */
  idempotencyKey: string;
}

/**
 * The classifier, injectable so a test can make the upstream fail on
 * demand. Production passes nothing and gets `classifierFromEnv()`.
 */
export interface UploadPhotoOptions {
  classify?: Classify | undefined;
  /**
  The public photo reconcile; production's is `syncPublicPhotosLater`.
  */
  publish?: ((scope: TaggedScope) => void) | undefined;
  /**
  Where a photo that did not decode is reported.
  */
  report?: typeof captureException;
}

export async function uploadPhoto(
  input: UploadPhotoInput,
  { classify, publish, report = captureException }: UploadPhotoOptions = {},
): Promise<string> {
  if (!isAllowedPhotoType(input.contentType)) {
    throw new InvalidPhotoError(photoTypeRefused(), { reason: "type" });
  }
  if (input.bytes.byteLength > maxPhotoBytes()) {
    throw new InvalidPhotoError(photoTooLarge(), { reason: "too-large" });
  }
  // Read from the header, before anything decodes it (task 128 · SAF-2,
  // register R-3): a 10 MB file can decode to ~96 MB, and the isolate has
  // 128.
  const uploaded = new Uint8Array(input.bytes);
  const refusal = headerRefusal(uploaded);
  if (refusal !== undefined) throw new InvalidPhotoError(...refusal);

  // A repeat of a submission already stored returns the key it made (law 8b),
  // even once that photo is deleted, so a late duplicate puts nothing back.
  // From the primary, where the key's row is written.
  const already = await keyedTarget(primaryCoreDb(), {
    userId: input.userId,
    kind: "entry_photo",
    key: input.idempotencyKey,
  });
  if (already !== undefined) return already;

  await ownEntry(
    primaryCoreDb(),
    input.entryId,
    input.userId,
    "cannot add photos to another user's entry",
  );

  const database = db();
  const existing = await database
    .select({ id: entryPhotos.id })
    .from(entryPhotos)
    .where(eq(entryPhotos.entryId, input.entryId));
  if (existing.length >= MAX_PHOTOS_PER_ENTRY) throw kitIsFull();
  // Refused while the classifier's holds on the runner's photos are at
  // their limit, before the day's count, so the refusal spends none of it.
  if (!(await hasHeldPhotoRoom(input.userId))) {
    throw new InvalidPhotoError(photosStillHeld(), { reason: "held" });
  }
  // One of the runner's day's photo uploads (SA-M14): after the repeat
  // check, so a retry of one submission is not counted again, and before
  // anything is decoded or stored.
  const claim = await claimLimit(database, "photo-runner", input.userId);
  if (!claim.isAllowed) {
    throw new InvalidPhotoError(photoLimitReached(), {
      reason: "day-limit",
      until: claim.until,
    });
  }

  // R2 then the row, which cannot be atomic (law 8c). A failure between them is
  // visible, so the user retries, and leaves only an unnamed object, which the
  // next delete on this kit clears with its prefix.
  const photoId = newUlid();
  const key = entryPhotoKeyFor(input.userId, input.entryId, photoId);
  const { stored, fingerprint } = await reencoded(uploaded, (error) => {
    report(error, {
      surface: "entry-photo",
      userId: input.userId,
      entryId: input.entryId,
    });
  });
  await env.MEDIA.put(key, stored, {
    httpMetadata: { contentType: "image/jpeg" },
  });
  const outcome = await storeRow(primaryCoreDb(), input.userId, {
    id: photoId,
    entryId: input.entryId,
    photoKey: key,
    idempotencyKey: input.idempotencyKey,
    fingerprint,
  });
  // A held photo waits for a person, not the classifier: Approve sends it
  // back to `pending`, and the screening-retry sweep screens it then.
  if (outcome === "held") return key;
  // The row was not written: the kit or the held-photo room filled up
  // meanwhile, the kit went, or a copy of this upload was stored first. This
  // one's object goes, and a copy's key is the answer.
  if (outcome !== undefined) {
    await env.MEDIA.delete(key);
    if (typeof outcome === "object") return outcome.already;
    throw refusalOf(outcome);
  }

  // Screened inline, so a photo that passes is visible at once. It can delay a
  // save but never fail one: the call has law 4's timeout, `screenPhoto` never
  // throws, and a row left `pending` is the screening-retry cron's.
  await screenPhoto(
    {
      scope: "entry",
      photoId,
      bytes: stored,
      contentType: "image/jpeg",
    },
    claim.receipt,
    classify ?? classifierFromEnv(),
  );
  // A photo that passed on a PUBLIC kit is copied to the public bucket now
  // rather than at the sweep (design 163 step 8). The reconcile reads the
  // rule itself, so a photo still pending, held or on a kit that is not
  // PUBLIC is left alone; in the background, so it never delays the save.
  (publish ?? syncPublicPhotosLater)({
    entryIds: [input.entryId],
    runnerIds: [],
  });

  return key;
}

/**
 * An upload the pipeline refused, as an answer: the sentence the screen
 * shows, and why (design 393), which says whether another photo would do.
 */
export type RefusedUpload = Readonly<{
  refusal: string;
  refused: UploadRefusal;
}>;

/**
 * `uploadPhoto` as a screen hears it: the key, or why the photo was
 * refused, which sending it again cannot change (Round 74 · 441). A form
 * `photoUploadFrom` has already refused is answered with that. Anything
 * else still throws. The app's API answers through this too, from
 * `refused`.
 */
export async function uploadPhotoAnswer(
  sent: RefusedUpload | (Omit<UploadPhotoInput, "bytes"> & { file: File }),
): Promise<RefusedUpload | { key: string }> {
  if ("refused" in sent) {
    return { refusal: sent.refusal, refused: sent.refused };
  }
  const { file, ...input } = sent;
  try {
    return {
      key: await uploadPhoto({ ...input, bytes: await file.arrayBuffer() }),
    };
  } catch (error: unknown) {
    if (error instanceof InvalidPhotoError) {
      return { refusal: error.message, refused: error.refusal };
    }
    throw error;
  }
}

/**
 * The photo's row, written only while the kit has room (SA-M14) and the
 * runner's photos held or waiting to be screened are under their limit:
 * the counts and the insert are one statement, so uploads racing for one
 * kit cannot all read three and all write a fifth, and uploads racing
 * for the runner's last held place cannot all take it. Its place is the
 * kit's count at that moment. Returns the id it wrote, or nothing when
 * either had no room.
 */
function insertWhileRoom(
  database: ReturnType<typeof db>,
  uploaderId: string,
  row: PhotoRow,
  screenStatus: (typeof entryPhotos.$inferInsert)["screenStatus"],
) {
  const inKit = sql`(SELECT count(*) FROM ${entryPhotos} WHERE ${entryPhotos.entryId} = ${row.entryId})`;
  const room = sql`${inKit} < ${MAX_PHOTOS_PER_ENTRY} AND ${photosHeldBelowLimit(database, uploaderId)} AND ${stillOpen(database, uploaderId, row)}`;
  return database
    .insert(entryPhotos)
    .select(
      sql`SELECT ${row.id}, ${row.entryId}, ${row.photoKey}, ${inKit}, ${row.idempotencyKey}, ${row.fingerprint}, ${screenStatus} WHERE ${room}`,
    )
    .returning({ id: entryPhotos.id });
}

/**
 * What else the photo's row waits on (design 321): its kit still there,
 * so an upload still being encoded when the runner retracted the kit, and
 * its media was cleared, stores nothing on a kit nobody can reach; and
 * its key not taken, so a copy of this upload racing it is answered with
 * the first one's photo, rather than failing on the photo's own UNIQUE
 * key and leaving its bytes behind.
 */
function stillOpen(
  database: ReturnType<typeof db>,
  uploaderId: string,
  row: PhotoRow,
) {
  const kit = columnQuery(
    database,
    outfitEntries,
    outfitEntries.id,
    eq(outfitEntries.id, row.entryId),
  );
  const key = columnQuery(
    database,
    idempotencyKeys,
    idempotencyKeys.targetId,
    and(
      eq(idempotencyKeys.userId, uploaderId),
      eq(idempotencyKeys.kind, "entry_photo"),
      eq(idempotencyKeys.idempotencyKey, row.idempotencyKey),
    ),
  );
  return and(exists(kit), notExists(key));
}

export type PhotoRow = Readonly<{
  id: string;
  entryId: string;
  photoKey: string;
  idempotencyKey: string;
  fingerprint: string;
}>;

/**
 * Writes the photo's row. A copy of an image removed as intimate (D-147) is
 * held for review while the fingerprint breaker has room: hidden from everyone
 * but its owner, with a Review row and the uploader's notice (D-162) in the same
 * batch. The match is read first, since a batch cannot branch on its own
 * results.
 *
 * `undefined` is a row stored for screening; `already` is the key a copy of
 * this upload stored first.
 */
export async function storeRow(
  database: PrimaryCoreDb,
  uploaderId: string,
  row: PhotoRow,
): Promise<"held" | Refused | { already: string } | undefined> {
  // From the primary (design 143): what was kept is an operator's write,
  // not this runner's, so the session's bookmark does not promise a replica
  // has it. Read from one, a copy posted seconds after its takedown would
  // miss the check and go to the classifier as any photo does.
  const isHeld = await isHeldAsRemovedCopy(
    primaryCoreDb(),
    row.fingerprint,
    uploaderId,
    nowSeconds(),
  );
  // The key's row is guarded (design 321): it is written only beside the
  // photo's own row, and never over a key a copy of this upload has
  // already stored. A miss rolls the whole batch back, the Review row and
  // notice of a held one included, so nothing is left naming a photo
  // nobody can reach, and a copy still being encoded after the first was
  // stored and deleted cannot put the photo back.
  const stored = isHeld
    ? await runGuarded(database, [
        // batch-unguarded -- a row refused for want of room writes nothing,
        // and the key's guard below, which needs it, then rolls back the rest
        insertWhileRoom(database, uploaderId, row, "hidden_pending_review"),
        ...guarded(database, keyOf(database, uploaderId, row), "photo-key"),
        enqueueForReview(database, {
          subjectType: "photo",
          subjectId: row.id,
          source: "fingerprint",
        }),
        screeningHoldNotice(database, uploaderId, row.id),
      ])
    : await runGuarded(database, [
        // batch-unguarded -- a row refused for want of room writes nothing,
        // and the key's guard below, which needs it, then rolls back the rest
        insertWhileRoom(database, uploaderId, row, "pending"),
        ...guarded(database, keyOf(database, uploaderId, row), "photo-key"),
      ]);
  if (stored.ok) return isHeld ? "held" : undefined;
  const already = await keyedTarget(primaryCoreDb(), {
    userId: uploaderId,
    kind: "entry_photo",
    key: row.idempotencyKey,
  });
  return already === undefined
    ? whyRefused(uploaderId, row.entryId)
    : { already };
}

/**
 * The upload's key row (design 321, #1404), naming the stored key the
 * first call answers with, written only while the photo's own row is
 * there as the batch runs.
 */
function keyOf(
  database: ReturnType<typeof db>,
  uploaderId: string,
  row: PhotoRow,
) {
  const photoRow = database
    .select({ one: sql`1` })
    .from(entryPhotos)
    .where(eq(entryPhotos.id, row.id));
  return keyRow(database, {
    userId: uploaderId,
    kind: "entry_photo",
    key: row.idempotencyKey,
    targetId: row.photoKey,
    while: exists(photoRow),
  });
}

type Refused = "full" | "still-held" | "gone";

/**
The error each refusal is answered with.
*/
function refusalOf(refused: Refused): Error {
  if (refused === "gone") return new NotFoundError("entry not found");
  return refused === "full"
    ? kitIsFull()
    : new InvalidPhotoError(photosStillHeld(), { reason: "held" });
}

/**
 * Which room the refused insert lacked: the kit itself, retracted since
 * the upload began, then the runner's held photos at their limit, each
 * read again from the primary, or else the kit's four places.
 */
async function whyRefused(
  uploaderId: string,
  entryId: string,
): Promise<Refused> {
  const kit = await firstColumnWhere(
    primaryCoreDb(),
    outfitEntries,
    outfitEntries.id,
    eq(outfitEntries.id, entryId),
  );
  if (kit === undefined) return "gone";
  return (await hasHeldPhotoRoom(uploaderId)) ? "full" : "still-held";
}

/**
 * The photo as stored: decoded and encoded again as a JPEG, so nothing the
 * runner's device wrote survives. The EXIF block carries where it was taken,
 * and a client's own redraw cannot be relied on.
 *
 * Screening classifies these bytes, since they are what a stranger is served.
 * The fingerprint is taken from the decoded upload (D-142).
 */
async function reencoded(
  bytes: Uint8Array,
  report: (error: Error) => void,
): Promise<{ stored: Uint8Array; fingerprint: string }> {
  // Lazily, as the closet does: a static import would instantiate the WASM
  // at worker startup, for every request, photo or not.
  const photon = await import("@cf-wasm/photon/workerd");
  return withReleased(
    decodedOr(
      () => photon.PhotonImage.new_from_byteslice(bytes),
      () =>
        new InvalidPhotoError(unreadablePhotoRefusal(), {
          reason: "unreadable",
        }),
      report,
    ),
    async (image) => ({
      // From the upload as decoded, before the encode below (D-142): the
      // hash describes what the runner sent, not our copy of it.
      fingerprint: await fingerprintOf(image, photon),
      stored: image.get_bytes_jpeg(ENTRY_PHOTO_QUALITY),
    }),
  );
}

/**
 * One more generation after the canvas step's 0.92 is invisible at 88.
 */
const ENTRY_PHOTO_QUALITY = 88;

/**
 * Whether `viewerId` may fetch this photo. The owner may, bar one a takedown
 * holds. Anyone else needs both halves: the entry passes the visibility rule as
 * this viewer sees it, and the photo passed screening. Signed out is refused
 * (R-109), as the pages that show these photos require a session.
 *
 * Found by primary key, the key's last segment, because `photo_key` has no
 * index and a lookup by it scans the table. The key is still compared, so a
 * real id under somebody else's prefix finds nothing.
 */
export async function isPhotoVisible(
  photoKey: string,
  viewerId: string | undefined,
): Promise<boolean> {
  if (viewerId === undefined) return false;
  const thisPhoto = and(
    eq(entryPhotos.id, entryPhotoIdOf(photoKey)),
    eq(entryPhotos.photoKey, photoKey),
  );
  const shownToOthers = and(publiclyVisibleEntry(viewerId), publicPhoto());
  // The author's own, but not one a copyright takedown holds (D-130).
  const ownedByViewer = and(
    eq(outfitEntries.userId, viewerId),
    photoItsAuthorSees(),
  );
  const allowed = or(ownedByViewer, shownToOthers);
  const rows = await db()
    .select({ id: entryPhotos.id })
    .from(entryPhotos)
    .innerJoin(outfitEntries, eq(outfitEntries.id, entryPhotos.entryId))
    .where(and(thisPhoto, allowed))
    .limit(1);
  return rows.length > 0;
}

export async function getPhotoObject(
  photoKey: string,
): Promise<R2ObjectBody | null> {
  return env.MEDIA.get(photoKey);
}

/**
This screen's sentence for each refusal, and why it was refused.
*/
function partRefusal(problem: FilePartProblem): InvalidPhotoError {
  const refusals: Readonly<
    Record<FilePartProblem, readonly [sentence: string, refusal: UploadRefusal]>
  > = {
    "not-form-data": ["expected multipart form data", { reason: "unreadable" }],
    missing: ["no photo in upload", { reason: "unreadable" }],
    "too-large": [photoTooLarge(), { reason: "too-large" }],
  };
  return new InvalidPhotoError(...refusals[problem]);
}

/**
 * Pulls a photo upload out of a multipart body. The size is checked against the
 * *declared* size, so an oversized upload is refused before its bytes are
 * copied out of the form: an answer, since its runner can pick another. A
 * body with no photo in it is no upload, and throws.
 */
export function photoUploadFrom(
  input: unknown,
): (z.infer<typeof uploadPhotoFields> & { file: File }) | RefusedUpload {
  const part = filePartFrom(input, "photo", maxPhotoBytes());
  if (!part.ok) {
    const error = partRefusal(part.problem);
    if (part.problem !== "too-large") throw error;
    return { refusal: error.message, refused: error.refusal };
  }
  const { file, form } = part;
  const fields = uploadPhotoFields.parse({
    entryId: form.get("entryId"),
    contentType: file.type,
    idempotencyKey: form.get("idempotencyKey") ?? undefined,
  });
  return { ...fields, file };
}

/**
 * Where a kit's photo is stored, by the two ids the app's address for it
 * holds, or nothing when the kit has no such photo. It says nothing of
 * who may see it: `photoResponse` does.
 */
// fallow-ignore-next-line code-duplication -- one call of a keyed-read helper; it rhymes with hasReacted, which asks another helper about another table
export function kitPhotoKey(
  kitId: string,
  photoId: string,
): Promise<string | undefined> {
  return firstColumnWhere(
    db(),
    entryPhotos,
    entryPhotos.photoKey,
    and(eq(entryPhotos.id, photoId), eq(entryPhotos.entryId, kitId)),
  );
}

/**
 * The cached GET for an entry photo. One that is not visible is *not found*
 * rather than forbidden: a 403 tells a stranger the photo exists.
 */
export async function photoResponse(
  key: string | undefined,
  viewerId: string | undefined,
): Promise<Response> {
  // Absent and blank in one check: the splat is `""` for `/feed/photo/`
  // itself, and neither is a photo. Written as one because an explicit
  // `=== ""` arm would be indistinguishable from letting it fall through
  // to the visibility check, which refuses it too — at the cost of a
  // query.
  return key && (await isPhotoVisible(key, viewerId))
    ? bytesResponse(key, RUNNER_CACHE)
    : notFound();
}

/**
 * The bytes of a photo a reviewer is being asked about.
 *
 * A different rule, not a missing one: the queue's photos are hidden *because*
 * they were reported, so `isPhotoVisible` would refuse them. `isAdmin` replaces
 * that check.
 *
 * It lives here, not in `modules/safety`, because feed imports safety and
 * safety imports nothing from feed (`docs/architecture.md`).
 */
export async function reviewerPhotoResponse(
  key: string,
  viewerId: string,
): Promise<Response> {
  // The route passes an empty string for a missing key or a signed-out viewer,
  // and neither needs a guard: an empty key is under no reviewable root, and an
  // empty id is never in the admin list.
  //
  // 404, not 403 and not a throw: either would tell a stranger the photo
  // exists.
  //
  // Only a photo's key (SA-M7): kit photos, garment photos and quarantined
  // copies. A key under any other root is not found, whatever the bucket holds
  // there.
  return isAdmin(viewerId) && isReviewablePhotoKey(key)
    ? bytesResponse(key, REVIEW_CACHE)
    : notFound();
}

/**
Whether this is a key under one of the roots Review shows a reviewer.
*/
function isReviewablePhotoKey(key: string): boolean {
  return [entryPhotoRoot(), GARMENT_PHOTO_ROOT, quarantineRoot()].some((root) =>
    key.startsWith(root),
  );
}

/**
 * A runner's photo: private, because it is only ever visible to people
 * the entry is shared with, so a shared cache must not hold it.
 */
const RUNNER_CACHE = "private, max-age=3600";

/**
 * What a reviewer is shown (design 157): held, reported or quarantined
 * material — suspected CSAM among it — which no cache may keep, the
 * operator's own browser included. Every request asks R2 again.
 */
export const REVIEW_CACHE = "private, no-store";

async function bytesResponse(
  key: string,
  cacheControl: string,
): Promise<Response> {
  const object = await getPhotoObject(key);
  if (object === null) return notFound();

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  // The stored type, checked rather than trusted (SA-M7): the photo
  // pipeline stores only these, so an object typed as anything else, or
  // not at all, is not found, and these routes only ever answer an image.
  if (!SERVED_PHOTO_TYPES.has(headers.get("content-type"))) {
    return notFound();
  }
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", cacheControl);
  headers.set("content-security-policy", MEDIA_POLICY);
  return new Response(object.body, { headers });
}

/**
 * The types the photo pipeline stores: a re-encoded kit photo is JPEG, a
 * garment photo's versions JPEG and WebP (`modules/closet/photos.ts`).
 */
const SERVED_PHOTO_TYPES: ReadonlySet<string | null> = new Set([
  "image/jpeg",
  "image/webp",
]);

/**
 * An enforced policy on the bytes themselves: an image needs no script,
 * no subresource and no origin, so a media response gets none.
 */
const MEDIA_POLICY = "sandbox; default-src 'none'";

function notFound(): Response {
  return new Response("not found", { status: 404 });
}

/**
 * Whether the runner has room for one more photo held or waiting to be
 * screened, read from the primary, since the answer decides whether an
 * upload is written: the rule the photo's own write carries.
 */
async function hasHeldPhotoRoom(userId: string): Promise<boolean> {
  const primary = primaryCoreDb();
  return doesConditionHold(primary, photosHeldBelowLimit(primary, userId));
}
