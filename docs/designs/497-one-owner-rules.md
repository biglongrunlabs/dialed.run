# Design: 497 a rule with one owner is asked of its owner (`one-owner-rules`)

> #1582, with the cutoff from its first comment. Would have caught #1029 and
> #917.

## Problem

Some rules live in one function, and a second caller goes around it: a page
that reads the weather in a way that takes the page down, a screen that works out
enrichment's retry day for itself. Each is one line in review and silent afterwards.

## Approach

One table-driven test, `test/architecture/one-owner-rules.test.ts`, in the style
of `one-link-rule`. A row has a name pattern, the files that may write it, and
why each may. It fails on a file with no reason and on a reason nothing needs.

| row                                                  | on main              | done here                           |
| ---------------------------------------------------- | -------------------- | ----------------------------------- |
| a page's conditions read (`observationsForRuns`)     | 14 calls outside it  | 7 fixed, 2 moved to the shared read |
| enrichment's retry day and tries (`abandonedBefore`) | 0 outside enrichment | row only                            |
| `HISTORY_LIMIT` declared once                        | 0                    | row only                            |

**The fix.** `feed/conditions` gains `conditionsOrNone` (the Following feed's own
catch, #995, moved) and `entryConditionsOrNone`. When the weather database can't
be read, the page draws its runs as it draws one with no observation, and the
error goes to Sentry with the page's name. Only the weather read degrades: a
core read that fails still fails the page.

**Left out.**

- The weather cache's writer: #1363 has a scan for it.
- A saving action handed to a component with no refresh: 85 on main, nearly all
  right (the component refreshes, moves on or keeps its own state).
- `LIKE` through one helper: 3 sites, none unbounded, and one builds its pattern
  in SQL from a column, which a helper could not measure.
- `observationsForEntries`: 6 callers, 2 of them pages (fixed here). The others
  count or match, where "none" would be a wrong answer, so a row would be mostly
  reasons.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens implemented: none; no new wording

## Test plan

- `one-owner-rules.test.ts` (worker): the app's source, then code each pattern
  finds and leaves.
- `test/feed/weather-down.test.ts` (worker): each fixed page with every weather
  statement throwing: the page answers, without conditions, and reports once.

## Issues

- Part of #1582, which stays open for the photo rule.
- Opens: none

## Open questions

- **The photo rule (#1601).** 10 comparisons of a photo's screening status sit
  outside `safety`, 9 of them the rule written out again; all agree today. Two
  predicates in `safety/rules` would replace them, but that door already exports
  45 names, its whole budget. Raising it is the owner's call.
- The runs list and a run's page still fail whole when the weather can't be
  read. A run with no conditions there offers to set them by hand, over a reading
  that exists, so drawing it as "none" is wrong too. It needs a state of its own,
  which is the owner's call. The row carries it as a reason.
