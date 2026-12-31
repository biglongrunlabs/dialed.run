# Design: 502 an interleaving harness, a few tables first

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

**Each writer runs as the app runs it.** Every press a runner makes asks the
app's own sign-in gates (`gatesFor`) over a real session row, as its server
function does. Without them the test reaches states the app refuses, and calls
them bugs.

**Only what matters to someone is compared.** An owed email counts if it would
still be sent, by what it says. A press's idempotency key is its own receipt, so
it counts only when it outlives the account.

No pair needs its own assertion. A table's file has the writers, the starts,
and a reader of what the writers leave, and hands them to `registry.ts`. The
runner, the gates and the purge they share are in `world.ts`. Three things keep it
honest: every function that writes the table must have a row, every writer must
change the table from some start, with a gap wherever it does (#2471), and the harness is tested on a lost update it
has to find.

**What a pair leaves that neither order does is named in its table** (`known`),
with just what it leaves in each gap. It is a fault the app still has, or a
result that is right all the same, and the comment beside it says which. The
test fails once the pair leaves anything else, so the line goes when the result
does (#2471).

## The tables so far

| table                      | writers | starts | combinations | test time, one worker |
| -------------------------- | ------- | ------ | ------------ | --------------------- |
| `account_deletions`        | 6       | 4      | 144          | 19 s                  |
| `notification_preferences` | 5       | 4      | 100          | 8 s                   |
| `strava_connections`       | 7       | 3      | 147          | 17 s                  |
| `processed_webhook_events` | 4       | 3      | 48           | 4 s                   |
| `photo_screenings`         | 5       | 3      | 75           | 13 s                  |
| `outfit_entry_items`       | 5       | 3      | 75           | 8 s                   |
| `invite_codes`             | 5       | 3      | 75           | 8 s                   |
| `data_exports`             | 5       | 5      | 115          | 11 s                  |
| `imports`                  | 8       | 4      | 256          | 35 s                  |
| `run_conditions`           | 7       | 3      | 147          | 27 s                  |
| `review_queue`             | 7       | 4      | 196          | 36 s                  |
| `held_take_downs`          | 4       | 2      | 28           | 20 s                  |
| `copyright_holds`          | 7       | 3      | 141          | 28 s                  |
| `moderation_actions`       | 7       | 2      | 98           | 23 s                  |
| `email_verifications`      | 8       | 4      | 256          | 43 s                  |

Each after the first was chosen because #1595's fixes touched it and few
functions write it. A writer here is a press or a job, so one function can be
two: a switch turned on and the same switch turned off.

`photo_screenings` has more presses than rows. Every delete of a photo carries
the one statement `screeningDeletes`. The runner's three deletes stand for it;
deleting or replacing a garment's photo and the Desk's removals are not tried.

`held_take_downs` and `copyright_holds` were named in #1595's comments. They share a kit, a hold and the
daily sweep, in `held-material.ts`. A take-down of held material is hidden at
once, and its delete is owed to the sweep, so `held_take_downs` is compared on
what others see now and on what is left after the next day's sweep. A photo's
own Remove is not tried: it is the same statement as the kit's.

`moderation_actions` is written by four functions, but two are helpers that
eight others call. A press stands for each kind of thing recorded: an account
closed, reopened, kept or renamed, a kit removed, and one its runner took back.
A garment's photo, removed or taken back, and the record of an outside report
are not tried.

`email_verifications` is compared on what is stored, and on whether any link
that was sent still works. By design, a resend overtaken by a confirmation
sends no email, where each order sends one that has nothing left to confirm.
The link for a read token is not tried: it is claimed as the Desk's deletion
link is.

## What it found

**Every table but `notification_preferences`: nothing.**

**One fault, since fixed (#2470): an unsubscribe while the purge ran**
(`notification_preferences`, 1 combination). The link was read, the purge took
the account, and the switch was written for a runner who was gone. The row held
an id, the kind and "off". Nothing cleared it. The moment was a few milliseconds.
It was reached again through `unsubscribeFn` itself, with only its TanStack
wrapper and the settings replaced.

**One hit was not real.** The hourly screening sweep, inside the purge, leaves
a review of a photo whose owner is gone. The purge starts at 12:00 and the
sweep at a quarter past, and a firing ends within fifteen minutes, so they do
not meet. That pair is left out (`apart`), with the reason beside it.

**One result is right all the same.** A second runner reports a kit while the
Desk removes it. In the last gap the kit goes and both runners are told. In
turn, whichever comes second is refused.

The first version of `account_deletions` reported four hits that came from the
test: it called the function without the sign-in check in front of it. That is
why every press now asks its gate.

**With an old fix undone, it fails.** Each was undone on its own, in the code as
it is now:

| table                      | undone                                                              | combinations that fail |
| -------------------------- | ------------------------------------------------------------------- | ---------------------- |
| `account_deletions`        | #1378: Keep leaves an age closure's deletion alone                  | 1                      |
| `account_deletions`        | #1377: an age closure holds to the deletion it read                 | 2                      |
| `account_deletions`        | #1345: an age closure's new deletion is always a week away          | 3                      |
| `strava_connections`       | #1094: Strava's own disconnect holds to the grant it is about       | 4                      |
| `strava_connections`       | #1497: an age closure takes a connection made since it looked       | 2                      |
| `processed_webhook_events` | #1101: a reminder is claimed only with its pairing                  | 2                      |
| `photo_screenings`         | #1086: a verdict is not written for a photo that is gone            | 3                      |
| `outfit_entry_items`       | #1091: a kit takes no garment deleted since it was read             | 2                      |
| `data_exports`             | an export is made ready only while it is being built                | 2                      |
| `imports`                  | #1327: a dead letter fails an import only while it is still waiting | 2                      |
| `imports`                  | #1607: a dead letter leaves an import the Desk sent again alone     | 1                      |
| `run_conditions`           | #1342: the hourly retry clears a copy only while its run is pending | 6                      |
| `review_queue`             | a decision holds to the row its page showed                         | 2                      |
| `review_queue`             | a decision acts only with its own settle                            | 3                      |
| `held_take_downs`          | #1606: a second take-down of a kept subject records nothing         | 1                      |
| `held_take_downs`          | #1605: a Remove takes down only what is still there                 | 2                      |
| `copyright_holds`          | the sweep's restore claims only a hold still due                    | 2                      |
| `moderation_actions`       | R-121: a rename that lost to another records nothing                | 2                      |

**What it does not see.** With #1403 or #1408 undone it still passes. Those two
hold a press to what its page showed, and a late press leaves just what one of
the two orders leaves. A stale press has a test of its own. So does #1331, a
second copy of one reminder: undone, it passes here too. So
`notification_preferences` has no old fix that shows it at work, only the fault
above. Nor does `invite_codes`: each of its older fixes, undone, passes here.
#1090, two imports of one activity, passes too. So do #1604 and the rule that a
hold's end gives back nothing taken down since: undone, both orders change with
the gap. The same goes for what holds a Keep, a Reopen or a closure to the
account as its page showed it.

## The tables left

Functions that write each table, the purge included. The time assumes three
starts and the 0.11 s a combination that the first five after
`account_deletions` took. The next five took 0.11 to 0.18 s.

| table            | functions | pairs | added test time, one worker |
| ---------------- | --------- | ----- | --------------------------- |
| `outfit_entries` | 10        | 100   | 33 s                        |
| `entry_photos`   | 11        | 121   | 40 s                        |
| `runs`           | 12        | 144   | 48 s                        |
| `notifications`  | 15        | 225   | 74 s                        |
| `user_profiles`  | 19        | 361   | 119 s                       |

`entry_photos` was first counted as 8. Screening and Review write it through a
table their caller names, which the registry's own search does not see.
`user_profiles` is not worth
it: most of its pairs are of columns that have nothing to do with each other.

## Contract touches

None. `vitest.config.ts` leaves `test/interleaving/` out of Stryker's runs: it
covers nearly every mutant in the writers and would lengthen each shard's dry
run, while the writers' own tests kill those mutants.

## Test plan

- `test/interleaving/interleave.test.ts` (worker): the harness.
- The fifteen other tests in `test/interleaving/` (worker): a table each.

## Issues

- Closes: #2471.
- Relates to: #1595, which stays open for the other tables, the gap before an
  outbound call and the replays its comments add.

## Open questions

- Which of the tables left are worth their time, if any.
