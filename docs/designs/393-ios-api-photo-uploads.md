# Design: 393 photo uploads on `/v1`

> Lane 33c, wave 33. #2146 (API-12c).
> Plan: `docs/ios/workplan/02-api.md`, "API-12c".

## Problem

The app can read a piece's photo and a kit's, and cannot add or remove one. This
brings the web's four photo functions to `/v1`, through the same pipeline and the
same screening.

## The rows

All four take a session (`requireUserId`, class `unconfirmed`, as the web's do).

| row                | method and path                               | mirrors                  | answers                                     |
| ------------------ | --------------------------------------------- | ------------------------ | ------------------------------------------- |
| `setPiecePhoto`    | `POST /v1/closet/pieces/{pieceId}/photo`      | `uploadPhotoFn`          | 201, the version and its path at each size  |
| `removePiecePhoto` | `DELETE /v1/closet/pieces/{pieceId}/photo?v=` | `removePhotoFn`          | 200, the piece's id                         |
| `addKitPhoto`      | `POST /v1/kits/{kitId}/photos`                | `uploadPhotoAction`      | 201, the photo's id; `Location` is its path |
| `removeKitPhoto`   | `DELETE /v1/kits/{kitId}/photos/{photoId}`    | `deleteEntryPhotoAction` | 200, the photo's id                         |

- **Which photo a removal means.** A piece's photo changes under one address, so
  `v` is required: the version the photo's own paths already carry. The row builds
  the web's `photoKey` from the runner, the piece and `v`. A photo replaced since is
  `CONFLICT`; one already gone is a 200. A kit photo's id is never reused, so its
  path is enough, and a repeat is `NOT_FOUND`: the app reads that as gone.
- **The upload** is `multipart/form-data` with one part, `photo`. The ids the web
  sends as fields are in the path and in `Idempotency-Key`, parsed by the same ULID
  schema. Any other part, or a second `photo`, is a 400.
- **A repeat of a key** answers what the first stored. A key first used on another
  piece or kit is `CONFLICT`, never a path to a photo that is not there.

## The multipart row

A row that says `files` (the media types its file may be) has its body read as a
form. Everything else about the frame is unchanged: the gate, the path, the query
and the key come first, and only then is the body read.

Its ceiling is `maxPhotoBytes` and 1 MB for the form, on these rows alone. The row
picks the ceiling, not the request's `Content-Type`, so a multipart body sent to any
other row still stops at 1 MB.

## Refusals

The two photo errors now carry a reason beside their sentence
(`lib/photo-refusal.ts`), and `api/photo-refusals.ts` gives each its code.

| what happened                          | code                          |
| -------------------------------------- | ----------------------------- |
| not a type we take                     | `PHOTO_TYPE_UNSUPPORTED`, 415 |
| over 10 MB, or over the pixel budget   | `PAYLOAD_TOO_LARGE`, 413      |
| empty, or not a picture we can decode  | `PHOTO_UNREADABLE`, 422       |
| earlier photos are still being checked | `PHOTOS_BEING_CHECKED`, 409   |
| the kit has its four                   | `KIT_PHOTOS_FULL`, 409        |
| the day's uploads are used up          | `RATE_LIMITED`, `Retry-After` |

Three of the four new titles are placeholders (#1879); the full kit's is
the owner's (2026-12-24, #2147).

Two changes to the upload the web shares. A file whose header reads and whose picture
does not decode is refused on a piece as `unreadable`, with "Photo upload failed."
(design 463), and the decoder's error is reported by its class. No screen shows it:
the browser decodes and redraws every picked photo first, and stops at one it cannot.
A piece's upload that fails for no reason we name is reported to Sentry, as design 463
has it.

## Limits

In the contract, on each upload's `photo` part (`photoFormSchema`), each read from
the web's constant: `maxLength` from `maxPhotoBytes`, the part's `encoding` from
`allowedPhotoTypes`, `x-long-edge` from `photoLongEdge`, and on a kit's
`x-max-per-kit` from `maxPhotosPerEntry`. **No limit differs from the web's.**

## Contract touches

- Schema, bindings, queues, crons: **none**. A row's method may now be `DELETE`.
- `scripts/api-contract/schemathesis.toml`: random bytes are not a photo, so the
  two uploads are left out of the check that well-formed input is accepted.
- `scripts/api-contract/hooks.py`: each of the two uploads goes under a key of its
  own. A repeated key answers with the first photo even once that is deleted, which
  Schemathesis read as a created photo gone missing. The unit tests hold repeats.
- Diagram: `screening.c4`, the two uploads' notes name the app's rows.

## Test plan

All vitest, `worker`.

- `test/api/photo-uploads.test.ts`: each row through the real frame with a real
  JPEG; a repeat, and a repeat for another piece; a fifth photo; another runner's
  piece and kit; each refusal's code; a stale and a late removal; no session, body
  unread.
- `test/ops/body-cap.test.ts`, `test/api/operations.test.ts`,
  `test/api/openapi.test.ts`: the ceiling, the form's step, the document.
- `test/closet/photos.test.ts`, `test/feed/photos.test.ts`: each reason.

## Issues

- Closes #2146. Opens: none.
