# Design: 472 A1's column joins A2 and A3's group

## Problem

At desk A1 (Add a run) starts at x=330 and A2 at x=168, so the column jumps
162 to the left between steps one and two. Round 62 · 340 rules on it.

## Approach

- **340.1:** `/runs/new` wears `DeskSplit`, as A2 and A3 do, with no rail. The
  rail's track stays, empty, so the column starts at x=168 at 1280. Below 1040
  nothing moves.
- **340.2:** from 720 the "No file?" line is left, under the action. On a phone
  it stays centred. A1's other foot line, "Wrong file?", has since moved into
  the duplicate receipt (Round 71 · 420), where it is already left. A2's "Not
  now" is built as ruled.

## Contract touches

- Schema, routes, bindings: **none**
- Screens: A1

## Test plan

- `e2e/conformance/a-desk-rail.conformance.spec.ts` (conformance, extended):
  A1's column and A2's both start at x=168; the foot line's words start there
  too, and are centred at 390. A browser spec, because happy-dom lays nothing
  out, and a route has no unit test.
- `test/ui/desk-split.dom.test.tsx` (dom): no rail keeps the track, and draws
  no rail.
- `test/modules/reminder-day-line.dom.test.tsx` (dom): the line goes left from 720.

## Issues

- Closes: #867

## Open questions

- **GUESS:** the Strava reminder's day line sits right under "No file?" and
  explains it (Round 56 · 250), so it goes left with it. The ruling does not
  name it.
