# Design: 474 The styling capture's holes

## Problem

Three styling audits ran on the committed capture (design 205), and each one
missed or mis-shot states a reviewer then had to rule on from the code
(#705). None of it is a product defect.

## Approach

- **Widths.** Resizing across a breakpoint can remount what was reached. So
  the audit specs run as three projects, `audit-desk`, `audit-tablet` and
  `audit-phone`, and each shoots only its own width. The suite still resizes,
  its own width first, and gains a 900px tablet shot. Onboarding is also shot
  at 600.
- **The page is put back.** After a shot the hook restores the viewport, the
  emulated colour scheme, the scroll and the focus.
- **Tall pages.** A page over the cap is shot in parts, cut at its `h2`s, up
  to eight.
- **Legal.** The spec fails on the not-found page. The skill says how to mark
  the texts published for one run, and undo it. The spec does not edit
  `docs/legal/` itself: a killed run would leave a draft marked for release.
- **Seed.** One row a brand, the app's own where it has one, and one product a
  spelling; a device only on
  Garmin runs; a public copy of each public kit's photos, served from the seed
  by a route on `photos.dialed.run`; one long public handle.
- **Now.** Your conditions reads the forecast cache (design 306), not the
  observations the seed wrote, so it had said "No weather yet" since. The
  seed writes twelve hours there.
- **States.** `e2e/audit/states.audit.spec.ts` reaches the ones #705 lists.
  `dense` and `gaps` lose their stale paths and controls.

## Contract touches

- Schema, routes, bindings: **none**. Screens: **none**.
- Shared tooling: `playwright.config.ts` (the audit projects).

## Test plan

- `test/e2e-support/shot-plan.test.ts` (worker): `sizeAt` at the app's
  breakpoints, `shotsFor`, `laneOf`, `shotParts`, the part's file name.
- `test/e2e-support/dense-seed.test.ts` (worker): one row a brand, unique
  products, Garmin devices, a public copy for each public screened photo, the
  new summary ids. The pinned digest moves.
- The capture is checked by running it, as in design 205.

## Issues

- Closes: #705

## Open questions

- **GUESS:** 900 for the tablet and 600 for onboarding: the middle of each
  range that had no shot.
