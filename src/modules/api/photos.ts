/**
 * A piece's photo and a kit's, added and taken off (design 393), through
 * the `closet/ops` and `feed/ops` functions the web's server functions
 * call: one pipeline, one screening, one day's count.
 */
import type { z } from "zod";

import { primaryCoreDb } from "../../env";
import type {
  addedPiecePhotoSchema,
  addedPieceSchema,
} from "../../lib/contracts/api-v1/closet";
import type { kitIdSchema } from "../../lib/contracts/api-v1/kits";
import type { piecePhotoFormSchema } from "../../lib/contracts/api-v1/photos";
import type { ApiSession } from "../../lib/contracts/api-v1/sessions";
import { entryPhotoIdOf, entryPhotoKeyFor } from "../../lib/entry-photo-key";
import { unlessNotFound } from "../../lib/errors";
import {
  garmentVersionId,
  garmentVersionKey,
} from "../../lib/garment-photo-key";
import { nowSeconds } from "../../lib/now";
import { removeItemPhoto, uploadPhotoFromForm } from "../closet/ops";
import { deleteKitPhoto, kitPhotoKey, uploadPhotoAnswer } from "../feed/ops";
import { captureException } from "../ops/sentry";
import { Created, Refused, REPORTED_FAILURE } from "./answers";
import { photoPathsOf } from "./closet";
import { unlessNotTheirs } from "./kits";
import { refusedPhoto } from "./photo-refusals";

interface InSession {
  readonly session: ApiSession;
}
interface OfPiece {
  readonly params: { readonly pieceId: string };
}

/**
An upload as its row hands it on: the form, parsed, and the press's key.
*/
interface Upload {
  readonly body: z.output<ReturnType<typeof piecePhotoFormSchema>>;
  readonly idempotencyKey: string;
}

/**
 * `POST /v1/closet/pieces/{pieceId}/photo`: the piece's photo, in place of
 * any it had, once per key. A key that stored another piece's photo is
 * `CONFLICT`; a failure the pipeline did not name was reported there, and
 * is a 500 here without a second report.
 */
export async function setPiecePhoto({
  session,
  params: { pieceId },
  body,
  idempotencyKey,
}: InSession & OfPiece & Upload): Promise<
  Created | Refused | typeof REPORTED_FAILURE | undefined
> {
  const { userId } = session;
  const form = new FormData();
  form.set("photo", body.photo);
  const saved = await uploadPhotoFromForm(primaryCoreDb(), userId, {
    form,
    itemId: pieceId,
    idempotencyKey,
  });
  if (!saved.ok) {
    const { refused } = saved;
    if (refused === undefined) return REPORTED_FAILURE;
    return refused.reason === "not-found"
      ? undefined
      : refusedPhoto(refused, nowSeconds());
  }
  const { photoKey } = saved.result;
  const version = garmentVersionId(photoKey);
  if (photoKey !== garmentVersionKey(userId, pieceId, version)) {
    return new Refused("CONFLICT");
  }
  const photo = photoPathsOf(pieceId, version);
  const added: z.input<ReturnType<typeof addedPiecePhotoSchema>> = {
    data: { version, photo },
  };
  return new Created(added, photo.full);
}

/**
 * `DELETE /v1/closet/pieces/{pieceId}/photo?v=`: the photo the app showed
 * taken off, or nothing for a piece that is not the runner's. One already
 * gone is done; one replaced since is thrown on, a `CONFLICT`.
 */
export function removePiecePhoto({
  session,
  params: { pieceId },
  query,
}: InSession & OfPiece & { readonly query: { readonly v: string } }): Promise<
  z.input<ReturnType<typeof addedPieceSchema>> | undefined
> {
  return unlessNotFound(async () => {
    await removeItemPhoto(
      primaryCoreDb(),
      session.userId,
      pieceId,
      captureException,
      garmentVersionKey(session.userId, pieceId, query.v),
    );
    return { data: { id: pieceId } };
  });
}

/**
 * `POST /v1/kits/{kitId}/photos`: one more photo on the runner's kit, once
 * per key. A key that stored another kit's photo is `CONFLICT`.
 */
export function addKitPhoto({
  session,
  params: { kitId },
  body: { photo },
  idempotencyKey,
}: InSession &
  Upload & { readonly params: { readonly kitId: string } }): Promise<
  Created | Refused | undefined
> {
  const { userId } = session;
  return unlessNotTheirs(async () => {
    const saved = await uploadPhotoAnswer({
      userId,
      entryId: kitId,
      contentType: photo.type,
      file: photo,
      idempotencyKey,
    });
    if ("refused" in saved) return refusedPhoto(saved.refused, nowSeconds());
    const id = entryPhotoIdOf(saved.key);
    if (saved.key !== entryPhotoKeyFor(userId, kitId, id)) {
      return new Refused("CONFLICT");
    }
    const added: z.input<ReturnType<typeof kitIdSchema>> = { data: { id } };
    return new Created(added, `/v1/kits/${kitId}/photos/${id}`);
  });
}

/**
 * `DELETE /v1/kits/{kitId}/photos/{photoId}`: one photo off the runner's
 * kit, or nothing when the kit has no such photo or is not theirs. The key
 * says whose it is; `deleteKitPhoto` answers the same for a photo it left.
 */
export async function removeKitPhoto({
  session: { userId },
  params: { kitId, photoId },
}: InSession & {
  readonly params: { readonly kitId: string; readonly photoId: string };
}): Promise<z.input<ReturnType<typeof kitIdSchema>> | undefined> {
  const key = await kitPhotoKey(kitId, photoId);
  if (key !== entryPhotoKeyFor(userId, kitId, photoId)) return undefined;
  await deleteKitPhoto(userId, photoId);
  return { data: { id: photoId } };
}
