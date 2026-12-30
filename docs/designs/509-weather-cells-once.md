# Design: 509 ask the weather cache for each cell once

## Problem

`conditionsForRuns` hands `observationsAtCells` one cache key per run-hour, so
runs in the same place and hour each pay for the same row (#492).

## Approach

`observationsAtCells` keeps one key per cell and hour before it splits them
into statements of twenty. Its caller already looks each run up by key, so the
answers don't change.

A key's hour is absolute (hours since 1970), not an hour of the day. So the
issue's own example, a runner's regular loop, saves nothing: each day is another
key. Runs share a key when they are in the very same hour: a group run on a page
of the feed, or one runner's warm-up and race.

Weather side of one `conditionsForRuns`, measured in the worker tests
(statements include the runs' own bands):

| 200 runs                       | statements | rows read  |
| ------------------------------ | ---------- | ---------- |
| all in one hour                | 13 to 4    | 400 to 201 |
| groups of ten in one hour      | 13 to 4    | 400 to 220 |
| two in one hour, each day      | 13 to 8    | 400 to 300 |
| one loop, a different day each | 13 to 13   | 400 to 400 |

A page of 20 stays at 2 statements; its rows fall from 40 to 21 when all share
an hour.

## Contract touches

- Schema changes needed: **none**; no index either
- New route files: none
- New bindings/queues/crons: **none**
- Screens: none

## Test plan

- worker: `test/weather/cells.test.ts`, a cell 40 runs share is asked for once,
  a neighbour in latitude, longitude or hour still is; 46 different hours take
  three statements
- worker: the feed's scaling tests, whose runs share one cell, now expect one
  statement for it (`observationWalk`)

## Issues

- Closes: #492
- Opens: none

## Open questions

`observationsForRuns` in the same file, which the runs list, the API and the
export use, also asks once per run. It isn't in the issue, so it is unchanged.
