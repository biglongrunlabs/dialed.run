# Design: 423 the iPhone's photo blur (PLAT-06, #1992)

## Problem

The friends build adds photos to a piece and a kit. The website promises that
an unblurred photo never leaves the device, and the app has to keep that
promise. This is the pipeline and its rule. The photo sheet and the screens are
FEAT-05c's.

## Approach

```mermaid
flowchart LR
  P["library: bytes"] --> D
  C["camera: pixels"] --> D["decode, upright, 2048 px at most"]
  D --> F["find faces"] --> M["BlurMarks: taps and cells"]
  M --> R["cover, encode, step the quality down"] --> B["BlurredPhoto"] --> U["upload"]
```

- **Geometry** (`DialedDomain/Photo/`): growing a face's box, taps, cells and
  the blocks each is reduced to are the web's rules, replayed from
  `Golden/photo.json`. One difference: areas are whole pixels taken outwards,
  so no edge of a face is half covered.
- **Faces are looked for on the whole photo, then on tiles** of 512 px that share
  a quarter (`FaceLook`). A detector shrinks what it is given, so one look misses
  a face that is not close up. Boxes that mostly overlap are joined into the box
  round both, so joining never uncovers a face. On a Mac it adds 0.2 s a photo,
  0.5 s at worst. When a look fails, what was found so far stays covered and the
  photo is `unchecked`.
- **Blocks, not a soft blur**, as on the web: what is thrown away can't be
  brought back.
- **The type gate** (`DialedPlatform/Photo/`). `PhotoDraft` is an open photo. Its
  pixels are private, and its only way out is `finished()`, which gives a
  `BlurredPhoto`. Nothing else can make one: its initialiser is internal to the
  package. The outbox and the API client take a `BlurredPhoto` and never `Data`.
- **`BlurredPhoto` says how it was made**: `checked`, `unchecked` (the detector
  could not look), or `blurOff` (the runner's choice, as on the web).
- **Metadata goes twice.** The encoder is given pixels, not the source's
  properties. Then every JPEG segment that could hold a place, a time or a
  camera is cut, since the encoder writes a small Exif block of its own.
- **Limits** are read from `openapi/v1.json` into `Generated/PhotoLimits.swift`,
  which the golden test holds.
- **Adapters** (`DialedAdapters/Photo/`): ImageIO decodes and encodes, Vision
  finds faces, Core Graphics draws. They hold no arithmetic.
- **Camera**: Apple's own screen, behind a protocol. With no camera, or access
  off, the answer says so and the library is still there.

`BlurredPhoto` was planned for `DialedDomain`. It is in `DialedPlatform`, beside
the only code that may make one, because Swift can't hide an initialiser from
one package and show it to another.

## Contract touches

- Schema, routes, bindings, `/v1`: **none**.
- `src/modules/safety/blur/paint.ts`: the block count is its own function, so the
  vectors call the web's rule instead of copying it. No change on the web.
- `ios/project.yml`: `NSCameraUsageDescription`, in the approved words. The
  owner's file, and approved
  (2026-12-23), with the app tests linking the adapters.

## Test plan

- `PhotoTests` (macOS): every web vector.
- `PhotoDraftTests`, `BlurredPhotoTests` (macOS, fakes): the three ways it was
  made, the quality steps, a photo that never fits, metadata cut, bad bytes.
- A gate test over the source: only the encoder's file can write an image, and
  nothing in the photo code touches a file.
- Hosted: a HEIC and a very large photo come out under the limits, with no
  metadata.
- **Recall** (2026-12-23, macOS): 78 openly licensed photos of runners, selfies
  and groups at 2048 px. One look at the whole photo found 123 boxes. The tiles
  added 112, and nearly all were faces, by eye. It still misses some, so covering
  a face by hand has to stay easy (FEAT-05c). The photos and their sources stay
  out of the repo, since their titles name people.
- Images in the tests are drawn in code. None is of a person.

## Issues

- Closes #1992 after the check on a real iPhone.

## Open questions

- None. Left for a real iPhone, on a signed build: the camera, and the time a
  photo takes.
