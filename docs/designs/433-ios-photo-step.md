# Design: 433 picking, taking and blurring a photo (FEAT-05c, #2147)

## Problem

A friend adds a photo to a piece or a kit: from the library or the camera, with
its faces covered on the phone first. The blur itself is #1992's (design 423).
This is the menu, the "Check the blur" sheet and the sending. The rulings are
round 73, items 10, 24 and 25, and the owner's of 2026-12-23 on #2147.

## Approach

```mermaid
flowchart LR
  A["Add photo menu"] --> L["Apple's picker"] & C["Apple's camera"]
  C -->|access off| O["Camera access is off"]
  L & C --> D["PhotoDraft: faces found"] --> S["Check the blur"]
  S -->|Use this photo| B["BlurredPhoto"] --> P["host's photos"] --> U["PhotoUploads"]
  S -->|Pick another| L
```

- **Packages.** `Features/Media` (logic) and `FeatureUI/MediaFeatureUI`. Two
  features use them and may not import each other or this one, so the app's
  composition hands each host the step: ask for a photo, get a `BlurredPhoto` or
  nothing.
- **`PhotoStepModel`**: the library, the camera, or access off, then the check. The
  library is Apple's picker, which runs outside the app, so the app never asks for
  access to the photo library. Camera access is asked for at the first Take Photo.
- **`BlurCheckModel`**: looking, ready, or failed; the switch, taps, cells, the
  sentence, and whether anything has changed. A changed blur makes Close and a
  swipe ask "Discard this photo?". What it shows is `PhotoDraft.finished()`, the
  bytes that would be sent. A look or a paint that a newer one replaces is dropped.
  A photo that can't be prepared has no Try again, which could only fail the same
  way: Pick another is the way on.
- **The tap rule** is the website's, by shared vectors from #1992: a tap takes off
  the smallest blur under it, a face's included, or adds one. The nine cells do
  the same for VoiceOver, Voice Control and a keyboard, and are drawn for all.
- **Blur faces** is remembered on the phone when off, as on the website. Anything
  that can't be read means on. Signing out turns it back on, so whoever signs in next
  starts with it on (owner, 2026-12-25).
- **`PhotoQueue`**: the photos of one form. Each gets its key when it is chosen
  and keeps it on every retry. They go one at a time, in order. One that went
  leaves; one that failed stays, to send again or take off. It is asked to send
  only after the kit or the piece is saved, so a failure loses neither. While they
  are sent none is added or taken off, and the form shows the photo without Replace
  and Remove from the moment it is submitted.
- **`PhotoUploads`** in `DialedOutbox` takes a `BlurredPhoto` and never `Data`: to a
  piece, or to a kit. `DialedClient` sends it to #2146's operations. The
  contract takes three kinds of picture, so the generated client labels the file as
  plain bytes, which the server refuses; `PhotoTypeMiddleware` says it is a JPEG.
- **A piece saved without its photo** leaves the form for "Garment saved, photo
  didn't.": Done, with Try again if the same photo could go up now, and Pick another
  if another could. With 50 sent today or ten being checked neither could, and the
  sentence asks nothing (owner, 2026-12-25). The piece is never sent twice, and Close
  asks nothing once it is saved, even with the photo on its way. The piece and its
  photo are one `Drafts.sending`, and Discard stops what has not left yet.
- **The piece's page** (round 73, item 10e): `PiecePhotoModel` and `PiecePhotoEdit`.
  Under the photo are Replace, which opens the same steps, and Remove, which asks
  first. A piece with none has the form's "Add a photo". A photo goes up as soon as
  its blur is checked. One that did not go says so in the website's words, "Your old
  photo stays." where there is one. Remove names the version on screen, so one put on
  since is not taken off: the question closes with no message, and the page is read
  again to show it. VoiceOver goes back to Remove, which opened the question
  and stays where it was; if the photo is gone, Add a photo is in its place. Read
  from the code, for a check on an iPhone to confirm.
- **Refusals** in the website's words: over 10 MB, 50 in a day, ten still being
  checked. A dropped connection can be tried again; a refused photo can't.
- **`-FakeCamera`** and **`-FakeFaces`** in `DialedDebugHooks` answer for the camera
  and the look for faces, for the simulator. **`-LosePhotoAnswer`** sends the first
  photo and loses the server's answer, for the retry's journey.

Order: (1) the interfaces and fakes; (2) queue and models; (3) the sheet, menu
and camera-off alert; (4) the piece's form, #1971's last step; (5) #2146's client.
The kit's row is 32c's screen: it gets the step and the queue.

## Contract touches

- Schema, routes, bindings, `/v1`: **none**. No third-party package.
- `ios/project.yml`: the two packages, under `packages:` and the app's
  `dependencies:`. Granted (owner, 2026-12-24).
- `PrivacyInfo.xcprivacy`: the blur switch is kept in `UserDefaults`, which Apple
  wants declared: `NSPrivacyAccessedAPICategoryUserDefaults`, reason `CA92.1`.
  Granted (owner, 2026-12-24).

## Test plan

- macOS, at 100%: `BlurCheckModelTests` (each sentence, changed or not, a stale
  paint, a face taken off), `PhotoQueueTests` (order, keys kept on retry, each
  refusal, one of several failing), `PhotoStepModelTests`,
  `PhotoUploadTests` (the form that is sent, its key, a refusal's code).
- `PiecePhotoModelTests`: sent, failed, left, removed, a photo changed since, a
  piece that is gone. `PieceScreenTests`: Remove asks first; a photo
  replaced since; a piece with no photo.
- `PhotoPipelineTests` (hosted): Apple's detector finds a drawn face where it is, on
  a whole photo and on a tile. No picture is of a person.
- `PhotoScreenTests`: found, nothing found, couldn't look, blur off, failed, camera
  off, discard, a photo on its way; dark and the largest text; the accessibility audit.
- `PhotoJourneyTests`: one from the library and one from `-FakeCamera`, each to a
  piece; a retry after a dropped answer stores one. It crosses the app and Worker.
- By hand on an iPhone: the real camera's photo arrives blurred.

## Issues

- Closes #2147. The kit's photos close with 32c's screen.

## Open questions

- None. A photo that can't be prepared says "This photo couldn't be prepared. Pick
  another photo." (owner, 2026-12-24): the website's ends "or cancel", and this sheet has
  no Cancel.
