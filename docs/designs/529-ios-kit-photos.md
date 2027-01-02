# Design: 529 up to four photos on a run's kit, on the iPhone

> #1974 (FEAT-06a), its last step. Online only. Plan: `docs/ios/workplan/08-screens.md`,
> FEAT-06a, step 6. Rulings: round 73, items 10 and 10a to 10d. Uses design 433's
> photo step and design 432's kit screen.

## Problem

A friend can log a run's kit in the app but can't add a photo of it. The website's
kit screen takes up to four. A photo that fails must never lose the kit.

## Approach

`Log` and `Media` may not import each other, so the app's composition joins them, as
it does for a piece's photo (`AddedPhoto`).

```mermaid
flowchart LR
  N["Next"] --> K["kit is attached"] --> P["photos, one at a time"]
  P -->|all went| V["verdict"]
  P -->|one did not| S["kit screen says so"]
  S -->|Next| P
  S -->|removed, then Next| V
```

- **`KitPhotos`** (in `Log`) is what the kit's model asks of the photos: how many are
  held, and "send them to this kit", which answers whether none is left. The app makes
  it from a `PhotoQueue` with a limit of `PhotoLimits.perKit`.
- **The kit first.** The run's store is told of the kit as soon as it is attached,
  before any photo goes, so a run closed in between opens at its verdict.
- **Next again** with the same kit sends only the photos, each under the key it got
  when it was chosen. Pieces or an audience changed since are sent first, by
  `KitSender`, as a change to the kit the run has (#2274).
- **A session that ends** while photos go up is logged in to again over the screen.
  The kit is not attached twice.
- **`KitPhotosRow`** (in `MediaFeatureUI`) is the website's row: "Photos · 2 of 4",
  the thumbnails, and the add box last, which opens the photo menu and leaves at four.
  A thumbnail opens `PhotoViewer`, whose foot has Remove. Under the row is the
  website's hint. The count and the limit include the photos that went already. While
  anything is being sent, the photos stay in view and do not open. The row sits after
  the pieces and before Next, and goes to the kit screen as a view, so `LogFeatureUI`
  never sees `Media`.
- **An open photo is in front of the form**, so it holds what the form does
  (`holdsEnclosingDraft`): Log in, a gate and the question before leaving come over it.
- **What did not go up** is said under the row and by VoiceOver, in the website's
  words, with the number still held. A refused photo's sentence says why, then "Your
  kit is attached. To go on, remove any photo still here and press Next."
- **What went wrong is scrolled into view.** "That's it" is at the top of the page and
  the reason at its foot, so without this a failure changes nothing in view. It holds
  for a kit that did not send too.
- **Closing** with photos that have not gone asks first. The kit is never called lost
  once it is attached. Discard, or closing anyway, sends nothing after what is on its
  way. Back asks nothing (design 432), and what Next sent goes on.
- **Another audience on a kit that is on** is a pick like any other: only Next sends
  it, and closing asks. It is owed (`OwedAudiences`) from when it is sent until it is
  answered.

## Contract touches

- Schema, routes, bindings, `/v1`, `ios/project.yml`: **none**.
- Screens: A2, the kit screen.

## Test plan

- `KitPhotoTests` (Swift, macOS, at 100%): the kit goes before the photos; the store
  hears of the kit when a photo fails; Next again sends only photos; a changed kit
  goes first; removed photos let Next go on; a session that ends; what Close asks.
- `PhotoQueueTests`: which refusals leave the rest to send.
- `LogScreenTests`: photos added, looked at and removed; one that failed; a refused
  one; the largest text; the accessibility audit.
- `LogJourneyTests`: the answer to a photo's upload is lost, and Next sends it again
  and opens the verdict. It crosses the app and the Worker.

## Issues

- Closes #1974.
