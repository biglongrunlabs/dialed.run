# Design: 502 an interleaving harness, one table first

## Problem

Most race bugs fixed since design 305 were a _different_ operation landing
between a handler's read and its write (#1595). Each fix has a test of its own
window. Nothing asks the question of the next pair of writers.

## Approach

`test/interleaving/interleave.ts` takes two writers of a table and a start. It
runs them in both orders, then runs the second in each gap of the first: the
moment before each write, single or batched, reaches D1. The second runs a
second later than the first, since two presses at one instant would share their
dates. What is left must be what one of the orders leaves. A writer that was refused ("This changed since
the page loaded.") must have written nothing, so then what the other leaves
alone is right too.

**Each writer runs as the app runs it.** The runner's request and Keep ask the
app's own sign-in gates (`gatesFor`) over a real session row, as their server
functions do. Without them the test reaches states the app refuses, and calls
them bugs.

**Only what matters to someone is compared.** An owed email counts if it would
still be sent, by what it says. A press's idempotency key is its own receipt, so
it counts only when it outlives the account.

No pair needs its own assertion. A table's file has the registry (`WRITERS`),
the starts, and a reader of what the writers leave. Three things keep it
honest: every function that writes the table must have a row, every writer must
change the table from some start, and the harness is tested on a lost update it
has to find.

**The first table is `account_deletions`:** six writers (the runner's request
and Keep, the emailed link, the Desk's age closure and Reopen, the purge), four
starts, so 36 pairs and 144 combinations.

## What it found

**On main, nothing.** All 144 combinations fit one of the two orders.

The first version of this test reported four hits, all in
`requestAccountDeletion`. They came from the test and not the app: it called the
function without the sign-in check in front of it, which refuses a runner who
already has a deletion pending.

**With an old fix undone, it fails.** Each was undone on its own, in the code as
it is now:

| undone                                                     | combinations that fail |
| ---------------------------------------------------------- | ---------------------- |
| #1378: Keep leaves an age closure's deletion alone         | 1                      |
| #1377: an age closure holds to the deletion it read        | 2                      |
| #1345: an age closure's new deletion is always a week away | 3                      |

#1378 and #1377 were fixed in #1435, and #1345 in #1390. Both are on #1595's
list.

## The other tables

A count of the functions under `src/modules` that write each table, squared. It
is a floor: a helper that is handed its table is not counted.

| tables                                  | pairs | added test time, one worker |
| --------------------------------------- | ----- | --------------------------- |
| this one                                | 36    | 15 to 19 s                  |
| the 17 others the issue's fixes touched | 1,155 | about 8 to 10 min           |
| all 60                                  | 2,077 | about 14 to 18 min          |

The time assumes four starts a table, as here, and is shared by the suite's
workers. `user_profiles` alone is 361 pairs, most of them of columns that have
nothing to do with each other.

## Contract touches

None. `vitest.config.ts` leaves `test/interleaving/` out of Stryker's runs: it
covers nearly every mutant in the writers and would lengthen each shard's dry
run, while the writers' own tests kill those mutants.

## Test plan

- `test/interleaving/interleave.test.ts` (worker): the harness.
- `test/interleaving/account-deletions.test.ts` (worker): the registry.

## Issues

- Relates to: #1595, which stays open for the other tables, the gap before an
  outbound call and the replays its comments add.

## Open questions

- Which tables next, if any.
