# Design: 483 one bad row does not end a cron's pass (`cron-loops`)

> #1337, with the step-list form from its first comment. Found first by #892,
> #903, #1190, #278 and #1038.

## Problem

A cron step that loops over rows and awaits a write for each, with no `try`
inside the loop, stops at the first row that throws. The rows come in the same
order each firing, so one bad row keeps every later one from its turn, every
hour. A bare `await` between a firing's steps does the same to the steps.

## Approach

A scan, `test/architecture/cron-loops.node.test.ts`, run by `npm test`. It is
not a lint rule: whether a loop's throw ends a pass depends on who calls it,
and a rule sees one file. The scan builds a TypeScript program from
`dispatch/scheduled.ts` and follows every function named from there.

**Loops.** It reports a `for … of` whose body awaits something that can throw
past it. The issue's first form (any such loop with no `try` in it) matched 32
loops for about 6 bugs. Reading what the code says cuts that to 8 loops, 7 of
them bugs:

| let through                                | because                       |
| ------------------------------------------ | ----------------------------- |
| a callee whose own awaits are all caught   | nothing reaches the loop      |
| a loop reached only from one row's `try`   | it ends that row and no other |
| `chunked(…)`, a written list, a closed set | its items are not rows        |

A `catch` that throws again does not count as one. That is how
`sweepCopyrightHolds` hid.

**Steps.** In `scheduled.ts`, every function on the way to `failuresOf` awaits
only another such function, or holds the throw.

**Opt-outs.** `// loop-aborts -- <reason>` and `// step-aborts -- <reason>`, read
by `eslint/opt-out.ts`, so they work as `batch-unguarded` does. One that covers
nothing is reported.

**The fixes.** Each loop catches one row's throw, reports it with that row's id,
and goes on (`attachEach` in `weather/attach.ts` is the model). The row keeps
the marker that makes the next firing find it. A pass that held a throw no
longer fails its firing: the report says which row, and the check-in is `ok`.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens implemented: none

## Test plan

- `cron-loops.node.test.ts` (node): the app's own source, then each form it
  reports and each it lets through, from memory.
- One worker test per fixed site, with a database trigger that refuses one row:
  the rows after it are done, the refused one is reported and still owed.

## Issues

- Closes: #1337
- Opens: none

## Open questions

None. Not covered: `while` and counted loops (here they page through one
statement), and `Promise.all` over rows.
