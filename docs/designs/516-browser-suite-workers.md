# Design: 516 the browser suite on two workers

## Problem

The Playwright suite runs one test at a time and is the longest check a PR
waits for (#461). Every spec shares one app server and one local database, and
SQLite takes one writer at a time, so more workers on one server fail.

## Measured first

All tests on 4 cores and 16 GB, as CI's runner has, Vite's cache empty. No run
had a locked database.

| workers            | 1        | 2        | 3        | 4        |
| ------------------ | -------- | -------- | -------- | -------- |
| built app, time    | 9.1 min  | 5.2 min  | 4.1 min  | 3.7 min  |
| CPU in use         | 29%      | 53%      | 68%      | 81%      |
| lowest free memory | 12.8 GB  | 11.1 GB  | 9.5 GB   | 7.6 GB   |
| dev server, time   | 19.5 min | 12.2 min | 10.5 min | 10.4 min |
| CPU in use         | 37%      | 63%      | 76%      | 84%      |
| lowest free memory | 11.1 GB  | 8.4 GB   | 5.4 GB   | 2.6 GB   |

**Two in CI**: about three quarters of what four would save, with half the
machine to spare. Three on a laptop. No one test decides the total: the longest
file is about 80 s on the dev server. What more workers cannot shorten is each
server's start and its demo accounts, 40 to 70 s a server on dev.

## Approach

**A server each.** Worker N has an app server, port, storage folder, vars, Vite
cache, Garmin stub and demo accounts of its own, all worked out from the run's
port and N in `e2e/support/worker-server.ts`. Playwright loads its config in
each worker, so `baseURL` and the origin the specs' seeds go to (design 501) are
that worker's there. `e2e/support/serve.sh` starts a server on a copy of the
local databases. Nothing is added to the Worker.

**One setting.** `CI_WORKERS` and `LAPTOP_WORKERS`, in that file. `E2E_WORKERS=1`
is one worker, for finding a fault. A recording and a styling capture take one.

**The reports are put together after the last test, by the runner's teardown:**

- Queries: every worker appends one line per request to one file. The table is
  the worst request of each route, so the order of the lines does not matter.
- Accessibility coverage: each page's coverage is a file, named by a hash of its
  source without the server's origin, and the visits are lines in one file. The
  merge is the one that joined a single worker's tests.
- Transcripts: one file per test, and no worker or port in its name or text.

No baseline is re-recorded and no floor moves. Against one worker, two gave the
same query table, transcripts and 149 paths, and 77.7% coverage against 77.8%.

**Tests no longer lean on each other.** Which files share a server changes from
run to run. Five runs in shuffled order found ten tests that failed out of the
usual order, and one query count over its baseline. Nine journeys left rows on a
shared account or the Desk, and now clear them (`clearRunner`); the safety
journey left its account closed, and reopens it; the closet journey made its two
products only when no earlier spec had, and seeds them.

## Contract touches

None: no schema, route, binding, screen or workflow.

## Test plan

- `test/e2e-support/worker-server.node.test.ts` (vitest): no two servers share a
  port or folder, the setting, and the vars a server gets.
- The suite itself: five full runs in a row on each server, and shuffled runs.

## Issues

- Closes: #461. Unblocks: #1252. Relates to: #2437.

## Open questions

None.
