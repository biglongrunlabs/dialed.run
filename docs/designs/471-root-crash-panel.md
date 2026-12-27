# Design: 471 The root crash in the signed-out panel

## Problem

The root crash (X2's band alone on paper, with Reload) sat in the centred 620
column as a marked guess (design 241). Round 62 · 342 rules it is
MEASURE.panel, centred, as the signed-out pages are.

## Approach

`Page` takes a `panel` width: 390, centred, with `SignedOutPanel`'s gutter.
`RootCrashedState` is its one user. Every other system state keeps the width
of the screen it replaces (R55·185).

The ruling names the width only, so the page's top space and the band's own
hugging Reload stay as they are.

## Contract touches

- Schema, routes, bindings: **none**
- Screens: X2's root crash

## Test plan

- `test/ui/page.dom.test.tsx` (dom): the `panel` width's measure and gutter.
- `test/modules/system-state.dom.test.tsx` (dom): the root crash wears it, and
  not the column.

## Issues

- Closes: #869

## Open questions

None.
