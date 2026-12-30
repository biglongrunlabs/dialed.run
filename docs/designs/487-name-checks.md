# Design: 487 two checks on what a control is called

## Problem

Three a11y audits in a row found one kind of problem by hand: a button or
link whose name doesn't say what it acts on, such as a "Decline" in every row
of a list (#1585). Nothing in the browser suite looked for it, though the suite
already visits every screen it was found on.

## Approach

**Two rules in the a11y fixture's own checker** (`e2e/support/a11y-page.ts`),
beside `target-44` and `name-space`, so every state a spec reaches is checked.
Both read a control's name and description as axe computes them, for the
links, buttons and folds a reader can reach: drawn, not inert or hidden, not
behind a modal.

- **`shared-name`**: two controls that do different things, heard the same,
  name and description both. Two links to one page do one thing.
- **`bare-verb`**: a name that is only a verb (`BARE_VERBS`), with no
  description, outside a titled dialog.

Both look at one page at a time. Two pages that say one name for two things
(#1637 A8's "Sign out") stay a human finding.

What a rule leaves alone is a row of `ALLOWED_NAMES`, with its reason.

**The issue's third rule is not built** (owner, 2026-12-27): a name that ends a
sentence, or runs past eight words. Of its 49 hits at least 16 were false, and
it can't tell a row that says too much from one meant to be read whole.

**The hits are fixed by a description, not a new name**: `aria-describedby`
at words already on the row, as garment detail's Edit and Retire do. The
feed's Useful is the exception. Its name already carried whose run it is, and
now also carries when, because two cards can be one runner's.

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: **none**. The spoken words were approved by the owner,
  2026-12-27.

## Test plan

- e2e (the fixture's own spec, `a11y.spec.ts`): each rule finds its planted
  problem, and passes the cases around it. Only a browser runs the checker.
- vitest dom, beside each component's tests: the control's description.
- Four past findings are put back, to see which the rules catch.

## Issues

- Closes: #1585

## Open questions

None.
