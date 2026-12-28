# Design: 500 the architecture site's reading order

## Problem

[architecture.dialed.run](https://architecture.dialed.run/) opened on a grid of
44 views sorted by name. Nothing said where to start, what matters most, or
which flow a "When a step is lost" view belongs to. The owner chose the order
(2026-12-28, #2429); this puts it in place and keeps it.

## Approach

- **Folders and `order`.** Each view goes in one of seven numbered groups, with
  a number of its own there. Recovery views, and `weatherGaveUp`, which is one
  in all but name, go in the group's "When a step is lost" folder. Only the
  `views` lines, the `order` lines and one title change in the flows' files; no
  step or note does, and no view id.
- **The site opens on `index`.** `landingPage.redirect` in a new
  `likec4.config.json`. It works with this site's hash routes on likec4 1.61.1.
  `index`'s description says what the app is and links to every flow in order,
  and its Runner box opens the new view.
- **`logRunStory`, "A runner logs a run".** Nine steps from
  `docs/product.md`'s logging loop, drawn between modules. Six link to the flow
  behind them; three have none yet and say so.
- **The check.** `scripts/diagrams/order.ts` is the rule, pure;
  `scripts/diagrams/model.ts` reads each view's place from LikeC4.
- **How to place a new flow** is in skill `architecture-diagrams`.

What LikeC4 decides:

- A menu lists a folder above the views beside it, so "When a step is lost" is
  drawn before its group's flows, whatever the order.
- A `/` in a title makes a folder. `linkOutStory`'s title held `/out`, so it
  loses those words, and the check catches the next one.
- A view in a folder has the folder in its computed title. `model.ts` now reads
  the view's own, so the recording and the audit don't say the folder aloud.
- A step can link only to a dynamic view, so the way back to `index` is a link
  in the description, and the way back from a flow is the header's back arrow.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens implemented: none

## Test plan

- `test/architecture/diagram-order.node.test.ts` (vitest, `node`): the real
  model has no problem, and each problem the rule names, on made-up views.
- `test/scripts/diagram-model.node.test.ts` (vitest, `node`): a view's folders,
  order and links as LikeC4 computes them, and its own title.

## Issues

- Closes: #2429
- Opens: none

## Open questions

None.
