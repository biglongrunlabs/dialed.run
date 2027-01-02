# Design: 541 photos on a run after its kit is saved (website)

Issue #2614, ruled in Round 74 · 441
(`docs/design-deltas/round-74.md`). The app's half is another lane's.

## Problem

A runner can add photos only while the kit is being saved. A photo taken, or
found, after that has nowhere to go, though the server already takes one for
any kit of the runner's own. This puts "Add photo" on the runner's own run.

## Approach

- **`entries/components/OwnPhotos.tsx`** (new) is the owner's photos on D: the
  pager, and under it one of three things: Add photo with the count, the band
  for a photo that failed, or nothing at four. Everyone else keeps the plain
  pager.
- **The pick is A2's:** `usePhotoPick`, then the route's blur step, then
  `uploadPhotoAction` with a key per photo (law 8b). Try again sends the same
  bytes under the same key, so a photo that did arrive is not stored twice.
- **W3 takes a note,** the line saying who will see the photo. It is the
  button's description too, so it is heard with "Use this photo".
- **The pager draws the photo being sent** last, from the browser's own copy,
  and turns to it once. It stays until the page's own list has the stored
  photo: the page draws what it read a moment after the reload settles, and a
  row that lost its last photo for that moment would turn back to the first.
- **Every refusal of a photo is an answer, not a throw.** A wrong type, a file
  too large and one that can't be read used to throw, which the page could only
  show as a failed upload with Try again. They now come back with their reason,
  on the kit step too. The app's API answers do not change.
- **[CHECKING] is for a photo screening has not answered for.**
  `getEntryDetail` gives the owner, and nobody else, `photosBeingChecked`.
- **No line about who will see the photo while the run is hidden for review,**
  since nobody else would.

**A limit.** "Leaving the page before it's sent adds nothing" holds while the
photo is still uploading: leaving stops the request. If the server already has
all of it, the photo is added, and is there on the next visit.

## Contract touches

- Schema changes: **none**. New bindings, queues or crons: **none**.
- New route files: none. `/feed/entry/$entryId` hands in the upload and the
  blur step, both required props.
- Screens: D (owner), W3 (the note), A2 (refusals say their reason).
- `EntryDetail` gains `photosBeingChecked`, and so does `GET /v1/kits/{kitId}`
  for the app's tag: optional, the owner's alone, and left out when there are
  none. It is a list of paths beside `photos`, since those are plain paths and
  an installed app reads them so. The Swift client is regenerated.

## Test plan

- dom: `own-photos` (new): each state, the count, focus, one photo at a time,
  Try again under the same key, Pick another, leaving mid-upload.
- dom: `photo-pager`, `photo-blur`, `use-photo-pick`, `entry-detail`.
- worker: `test/feed/photos` (each refusal as an answer),
  `test/safety/upload-screening` (the tag's field is the owner's alone),
  `test/api/verdict` (the same of the app's field),
  `test/api/photo-uploads` unchanged, which shows the app's answers held.
- e2e: the feed journey adds a photo to a saved run, because the blur step
  needs a real canvas and the page a real reload. D's transcript is redrawn.

## Issues

- Closes: none. #2614 stays open for the app's half.
- Opens: none so far.

## Open questions

None. The owner approved the new words on 2027-01-01.
