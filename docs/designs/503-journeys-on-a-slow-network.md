# Design: 503 the journeys on a slow network

> #1252. The figures come from a rough version, made before the build. The
> owner answered the questions on 2026-12-28 (§Decided). What the build does
> differently is in §As built.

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

- `e2e/support/slow-network.spec.ts` (edge case: only a browser draws frames): for
  each check, a page that must fail it. Two that must pass: a press that starts a
  load, and a page left with its failure showing.
- The journeys, unchanged. No new journey.

## Issues

- The build closes #1252. Opens: none.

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

## As built

- `e2e/support/slow-network.ts` holds the calls and waits for quiet;
  `slow-watch.ts` is the watcher in the page. Both ride on `demo.ts`'s `test`,
  on for the `demo` project against the build, and off while recording.
- **A call the server gives no answer to is named in the run's log** (#2579),
  with the reason, since the page can only say its connection dropped. A read
  whose connection was reset is asked for once more; a write never is.
- **Quiet counts calls too**: no call pending for 250 ms, as well as nothing
  drawn. A loader that makes several calls in a row has none pending for a
  moment between two, and a journey slipped through there.
- **A press restarts the quiet wait**, since what it sets off takes a frame or
  two to show.
- **A button that rests before a new document** counts, not only before the
  router's own move. This found two faults the rough version could not: Strava's
  Disconnect, and a form whose session had lapsed. Both are fixed with the build.
- The whole job took 6 min 36 s without this and 9 min 48 s with it, on two
  workers in a cloud session.
- A slow journey has three times its usual time limit (`testInfo.slow()`).
- Only the test's own context is slow. A second browser that a journey opens is
  not, and is not watched.

## Open questions

None.
