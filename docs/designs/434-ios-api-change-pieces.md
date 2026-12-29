# Design: 434 the app's API changes a kit's pieces, and takes who sees it

> Lane 33a, wave 34. The API half of #2269, one operation of API-13b (#1982,
> `docs/ios/workplan/02-api.md`) brought forward. Builds on designs 321 and 383.

## Problem

A run has one kit, and an attach never replaces it. When an attach's answer is
lost and the runner then picks another piece, the app has no way to put that
piece on the kit. The website does it with Change pieces. The owner's call
(2026-12-24): changed picks are a new action, sent as one, and one key never
carries two different contents.

The same day the owner approved a new choice on the app's kit screen: who sees the
run, set to the runner's default, as they log the kit.

## Approach

| id                | method and path               | mirrors              |
| ----------------- | ----------------------------- | -------------------- |
| `changeKitPieces` | `PUT /v1/kits/{kitId}/pieces` | `changePiecesAction` |

Body: `pieceIds`, the whole kit, 1 to 40, so a piece left out comes off with its
flag; and `revision`, the kit's as `GET /v1/kits/{kitId}` said it. The answer is
the kit's id, as an attach's and a verdict's are. It is the API's first `PUT`,
which the plan leaves to the first row that replaces a thing whole.

**No key.** The revision holds the write (design 321), and nothing is created.

| the request                                       | the answer                         |
| ------------------------------------------------- | ---------------------------------- |
| the kit already holds exactly these pieces        | 200, nothing written, any revision |
| an older revision, and other pieces               | 409 `CONFLICT`, nothing written    |
| adds a retired, deleted or another runner's piece | 409 `CONFLICT`, nothing written    |
| keeps a retired piece that is on the kit          | 200                                |
| a kit taken back, or another runner's             | 404 `NOT_FOUND`                    |

- The first row is a lost answer sent again. A copy that arrives while the first
  is still landing gets it too: `changePieces` now looks again when it finds its
  revision taken. The website's save gains the same.
- Both conflicts have one code, as an attach's piece has. The app reads the kit
  and the options again: a revision that moved is the first, a pick no longer
  offered is the second. It resends nothing by itself.
- A piece deleted as the change is saved is left off (#1091), as an attach
  leaves it. The app compares the kit it reads next with what it sent.
- A late copy of the attach that made the kit finds its key and changes nothing.

`feed/ops` gains `savePieces`, the one body of the website's action and this row.
A refused piece becomes an `UnusablePieceError`, which the API answers as a
conflict; it is still a `ForbiddenError` to the website.

### Who sees the kit

`visibility`, in the verdict's words (`private`, `shared`, `public`):

- **`GET /v1/runs/{runId}/kit-options`** answers it: the run's own kit's, or what
  a new kit would start at.
- **`POST /v1/kits`** takes it, optionally. Left out, the runner's default
  applies, so the website and older callers do not change. A run that has a kit
  keeps that kit's, whatever key the attach came by.
- **`changeKitPieces`** takes it, optionally, and writes it with the pieces and the
  run's copy (D-175) in one batch. Left out, it stays. "The kit already holds
  this" then means its pieces and, when sent, who sees it.

An unconfirmed runner's kit is stored private whatever is sent (D-50), and
compared as stored. `public` on one kit does not ask for a public profile, as the
verdict's does not: only the default does (D-151).

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens implemented: none; the app's part is #2269's own
- `openapi/v1.json` and the Swift client, regenerated
- Protected files: `test/architecture/api-parity-lists.ts` and
  `api-parity.test.ts` (one row fewer pending),
  `run-conditions-writers.node.test.ts` (one more writer of an entry's audience), and
  `system-account.test.ts` (one more reader of a runner's own rows)

## Test plan

All vitest.

- `test/api/change-pieces.test.ts` (`worker`): each row of the table above, and
  an attach that arrives again after a change.
- `test/feed/change-pieces.test.ts` (`worker`): a copy of a press still landing,
  and a press another one lands before.
- `test/api/kit.test.ts` (`worker`): an attach at the default and at each choice,
  by an unconfirmed runner, again by the same key and a newer one, and a private
  one read by a follower; the picker's `visibility` with a kit and without.
- `acceptance/specs/kit/change-pieces.accept.ts`: a kit's pieces changed, by its
  own runner only.

## Issues

- Advances: #2269 (the app's part closes it) and #1982.

## Open questions

None.
