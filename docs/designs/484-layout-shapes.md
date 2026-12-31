# Design: 484 shapes of markup no other test sees (`layout-shapes`)

> #1587, with the three scans of #1590.

## Problem

The styling audits kept finding the same three shapes: a 44px target that
makes its line of text 44 tall, a current or pressed state nothing draws, and
a size on an inline element, which does nothing. #1590 adds three that axe has
a rule for, on states no browser spec ends on. happy-dom lays nothing out, so
no component test sees any of them.

## Approach

One scan, `test/architecture/layout-shapes.node.test.ts`, run by `npm test`.
The issues asked for text scans. A tag's own text does not say what these turn
on: whether a `span` is a flex item, or an `id` is drawn once per row, is
written where its component is used. So `test/architecture/jsx-tree.ts` reads
`src/` with the TypeScript compiler, and answers two questions: which element
is this drawn in, and which classes can it wear.

| shape                     | as the issue words it | with the tree | real |
| ------------------------- | --------------------- | ------------- | ---- |
| target in a line of text  | 69                    | 6             | 5    |
| state not drawn           | 16                    | 0             | 0    |
| size on an inline element | 8                     | 2             | 2    |
| id not from `useId()`     | 67                    | 0             | 0    |
| paragraph as a heading    | 3                     | 0             | 0    |
| scroller with no focus    | 6                     | 1             | 0    |

"Clear filters" is in two rows, so that is eight places, six of them real.

What each shape lets through, and why:

- **Target:** a link with a box, or alone on its line. Contract 03 wants those
  44 tall. A line is words beside the control, or an `items-baseline` row.
- **Id:** one that is not in a list. A page's one form has one `username`.
- **Paragraph:** a value at title size (a run's distance). It is no heading,
  and axe finds nothing on those screens.
- **Scroller:** one that always holds a control, as axe does: Tab reaches it.

**The fix for a target** is R55·180's, already used elsewhere: padding
against an equal negative margin. The hit area stays 44 and the line keeps its
own height. A link in a sentence can take the inline exception instead.

**Opt-outs.** `line-target -- <reason>` and `bare-scroller -- <reason>` on the
line before, read by `eslint/opt-out.ts`. One that covers nothing is reported.

## Contract touches

None: no schema, route, binding or wording.

## Test plan

- `layout-shapes.node.test.ts` (node): the app has none of the six, and each
  shape is found and let through in a probe read from memory.
- An assertion in the component test of each fixed place (dom).

## Issues

- Closes: #1587.
- Opens: none. #1830's shape, a space dropped at a flex item's edge, is not
  in this scan.

## Open questions

- The legal tables have no focusable scroll region. Both fit from 320 up, so
  nothing scrolls today. A region would need a spoken name, which is wording.
