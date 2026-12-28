# Design: 503 the journeys on a slow network

> #1252. Design only. The figures come from a rough version that is not in
> this PR. The owner answered its questions on 2026-12-28 (§Decided); the build
> is a PR of its own.

## Problem

In tests a server call answers in a few milliseconds; in production it takes
0.4 to 0.7 seconds. So a screen that draws in stages shows them only to a
runner. The first deploy found three: a block that flips while it loads (#1253),
a submit button that comes to rest before the page leaves (#1254), a failure
that flashes over a form (#1251). I planted one of each and ran the sign-in and
feed journeys as they are today, every check on: **both passed**.

## Approach

Three parts, in the `test` fixture every journey already uses.

1. **400 ms on every call the page makes** (a `fetch` to our own origin). It
   **holds the answer, not the request**. Holding the request failed two sound
   journeys, theme and public pages: they load a page straight after a press,
   which cancelled a save that in production has already left.
2. **A quiet screen before each press**: every call answered, and nothing drawn
   for 250 ms, for at most 3 seconds. Without it a journey reads the first value
   and moves on: the planted flip was caught at 200 and 700 ms, missed at 400.
3. **A watcher** that reads the page once a frame, starts afresh at each press,
   and fails the test on any of these:

| check                | what it says                                                      | catches |
| -------------------- | ----------------------------------------------------------------- | ------- |
| back to waiting      | a block that showed a value has `aria-busy` again, with no press  | #1253   |
| flipped back         | a block's words changed and changed back, with no press           | #1253   |
| rest before leaving  | a button stopped working (`aria-busy`), and then the page changed | #1254   |
| failure that flashed | a failure band came and went, with no press                       | #1251   |

A block is anything with a `data-part`, a form, a named section, a tab panel or
`main`. The tab bar is left out: its brackets are the press's own answer.

**Which journeys: all 22.** Five make 57% of the 671 delayed calls (account,
closet, onboarding, auth, run logging), but the others are cheap, and a list of
slow journeys is one more thing to forget. The other specs stay fast.

**How much delay.** With the quiet wait in, the watcher caught all three at 0 and
at 400 ms. The delay buys margin: the button rested for 31 to 44 ms at 0, two or
three frames, and 439 to 501 ms at 400. It also gives answers that race the time
to land in the wrong order. 200 would halve the margin; 700 only adds time.

**On main today: no hits.** All 22 pass at 400 ms, transcripts included. The
watcher raised one false alarm, a failure still drawn while the next page
loaded, and its rule now allows for that. #1253 was seen only in Safari, and
this runs in Chromium.

## What it costs

The 22 journeys and their set-up took **6 min 34 s** as they run today and
**10 min 41 s** with all three parts: 4 minutes more. One run each, on the built
app in a cloud session that was also running mutation checks.

- **A. In the `e2e (build)` job (chosen).** It repeats the journeys the
  `e2e` job runs, so one of the two can be the slow one. It takes 15 to 21
  minutes, and `e2e` 24 to 34, so a PR should wait no longer. No workflow edit.
- **B. A job of its own.** About 2 minutes of set-up and build, then the slow
  journeys: about 13 minutes of runner time a PR, and a workflow edit.
- **C. Nightly.** The same 13 minutes once a day, and a workflow edit, but a
  fault shows only after its merge.

## Contract touches

- Schema, routes, bindings, queues, crons: **none**.

## Test plan

- `e2e/support/slow-net.spec.ts` (edge case: only a browser draws frames): for
  each check, a page that must fail it. Two that must pass: a press that starts a
  load, and a page left with its failure showing.
- The journeys, unchanged. No new journey.

## Issues

- #1252 stays open for the build. Opens: none.

## Decided

The owner, 2026-12-28:

1. **It runs in the `e2e (build)` job**, option A.
2. **It fails a PR from the day it lands**, with no reporting-only time.
3. **Dropped and failed calls** stay for later.

Because it blocks from the first day, the build runs the 22 slow journeys at
least five times on a quiet machine before its PR opens, and the PR lists every
false alarm with its cause. A false alarm is fixed in the watcher's rule, never
by a retry or by leaving a journey out. The PR also shows each of the four checks
failing on its planted fault, and the job's time before and after. The build
starts once #2445 is on main, since both change what every spec runs on.

## Open questions

None.
