# Design: 502 an interleaving harness, one table first

## Problem

Most race bugs fixed since design 305 were a _different_ operation landing
between a handler's read and its write (#1595). Each fix has a test of its own
window. Nothing asks the question of the next pair of writers.

## Approach

`test/interleaving/interleave.ts` takes two writers of a table and a start. It
runs them in both orders, then runs the second in each gap of the first: the
moment before each write, single or batched, reaches D1. What is left must be
what one of the orders leaves. A writer that was refused ("This changed since
the page loaded.") must have written nothing, so then what the other leaves
alone is right too.

No pair needs its own assertion. A table's file has the registry (`WRITERS`),
the starts, and a reader of what the writers leave. Three things keep it
honest: every function that writes the table must have a row, every writer must
change the table from some start, and the harness is tested on a lost update it
has to find.

**The first table is `account_deletions`:** six writers (the runner's request
and Keep, the emailed link, the Desk's age closure and Reopen, the purge), four
starts, so 36 pairs and 144 combinations.

## What it found on main

Four combinations fit neither order, and none of the hits is false. All four
are one read: `requestAccountDeletion` (`account/data/deletion.ts`) reads the
pending deletion's date, and its insert is not held to that date. It is the
site the issue names.

- **A Keep, or a Reopen, in the gap:** the new request takes the old date, so
  the runner has less than the promised week.
- **The purge in the gap:** a deletion and its key are left for an account that
  is gone. The next firing removes them.

They are listed as `KNOWN` and asserted to miss still, so the fix has to take
its row out. The fix is not in this change: the registry's first table was to be
reported before going on.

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

- Which tables next, and whether to fix the request's date first.
