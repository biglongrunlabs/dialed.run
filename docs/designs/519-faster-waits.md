# Design: 519 Waits that look at once (#2434)

## Problem

XCTest's `waitForExistence` rests for a second before its first look, even at
what is already on the screen. On one of the three parts of CI's screen tests,
283 of 292 waits found their element at that first look. The second before it
came to 294 s, 15% of the part's test time.

## Approach

**One loop, in `Waits.swift`.** `becomesTrue` looks at once. Then it looks again
after 0.2 s, and each pause is half as long again as the last, up to a second.
The last look is at the limit. No limit gets shorter. Looking every tenth of a
second is known to have crashed test runs elsewhere, because a look is work for
the machine too (<https://eng.wealthfront.com/?p=3423>).

**XCTest's names, our waits.** `waitForExistence`, `waitForNonExistence` and
`wait(for:toEqual:timeout:)` are declared again in the test target, so every
wait in it, and every one written later, is the fast one. A new name would have
to be remembered, and a lint rule kept to insist on it.

**A tap waits for its target to stop.** The lost second also gave a sheet time
to finish rising. `tapAtRest` taps once its target has been in the same place at
two looks in a row. Every tap uses it except two kinds: a tap on a point of the
screen, which has no place to compare, and the offer to save a password, which
fades under the tap and is tapped again.

## Contract touches

- Schema, routes, bindings, queues, crons, configs: **none**.
- Only test code changes. The app is as it was.

## Test plan

- `HarnessWaitTests`: what is there at once, what comes late, what never comes
  (it is waited for to the very end), what moves and then stops, what never
  stops, and the length of each pause. The answers are made up there, so nothing
  depends on the machine.
- The whole screen suite and the journeys on one simulator, with no retries.
- Repeated runs by turns with the waits as they were. Failures are counted
  first, then the time of each class.

## Not done

- A plain `.tap()` is still possible. Refusing it takes a line in the lint
  rule, and entries in `guardrails.config.json`.
- `staysHittable` still looks four times a second. It watches for something that
  must not happen, for a few seconds, in two places.
