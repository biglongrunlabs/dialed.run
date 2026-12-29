# Design: 508 name the branches the browser tests miss, and reach more

> #2442 and #1779. The owner wants the figure raised by tests; the recorded
> one is never lowered.

## Problem

Design 161's coverage figure says how many of the components' branches the
browser tests reach, so how many states the accessibility checks see. When it
fell, it named nothing (#1779). It had also slipped to 77.5% against a
recorded 77.87%, inside the 0.4 allowed for noise and nearly out of it.

## Approach

- **Every run names what it missed.** The teardown writes
  `test-results/a11y/missed-branches.json`: each component, then `line:column`
  and the source that begins there. `diff` compares two runs. It sits beside
  `coverage/`, not in it, because CI already uploads the first after a failed
  run and leaves the second out. The failure names the file.
- **Tests for states a runner meets**, chosen from that list: empty, failed,
  and part-way. Each signs in a runner of its own
  (`e2e/support/logged-runner.ts`), so "All logged" depends on no other spec,
  and each answer that must fail is dropped or given in the test. None waits on
  a service or a clock.
- **What moves between runs.** Four whole runs were compared by their lists.
  Two of main's code missed the same 917 branches. Two with the new tests, one
  of them held to a single core, differed by one: a Settings link's
  "navigating" word, which only a slow machine draws, worth 0.02 of a point.
  Holding that answer to settle it isn't worth a test. CI's figures on main
  and on open PRs spread further, 77.5% to 77.8%. That was not reproduced
  here. The locked database #2437 removed is a likely cause, unproven, and the
  list now comes with any failed run.

## What the new states showed

- A band the runner set, on the backlog's picked row at the desk, was 4.3:1.
  Fixed: `--quiet` there, as the run line beside it already is.
- The kit picker's category chip is drawn "+ Hands / head 1" and heard with its
  plus. Holding a pick, it is named in other words than it draws, which voice
  control can't match. Its words are the owner's, so no spec draws it yet.
- After Try again saves a backlog row, focus falls to the page's top.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens: DS2 only, one colour. No design-delta beyond it.

## Test plan

Six Playwright tests, in `*-states.spec.ts` under `verdict/`, `closet/`,
`public-pages/` and `feed/`; each header says what it covers. The figure counts
only what a browser reached, and contrast, Tab order and reflow need one. No
journey is extended: each state needs an account that holds nothing else.
A seventh, `account/delete-refused.spec.ts`, holds the delete sheet's two password
refusals. Since #2452 the account's journey leaves that sheet by a page load,
which the figure doesn't count (design 161).
`support/a11y-coverage.spec.ts` gains a check that the missed branch is named.

## Issues

- Closes: #2442, #1779
- Opens: none; the last two findings above are the owner's to place

## Open questions

None.
