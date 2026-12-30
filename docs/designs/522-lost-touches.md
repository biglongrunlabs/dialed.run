# 522: touches the simulator loses

iOS's simulator sometimes loses a touch: XCTest reports it done, and the app
gets a finger that lands and is cancelled. A good PR then fails on a screen
that never changed. Seen twice in CI, a tap and a swipe (2026-12-29 and 30).

## The cause

XCTest makes a virtual touchscreen for each touch. The simulator's `backboardd`
registers it on one thread while the touch's first event arrives on another. If
the event is first, the touchscreen is set up twice. The landing goes to one
and the rest to the other, which refuses it. Its log says both: `unknown
digitizer` (or `from unsupported service`), then `skipping event`.

Slowness alone doesn't do it: of 769 touchscreens, 44 took 2 ms or more to set
up, and two of those were lost. No prevention is known. A wait between presses
can't be one, because the race is inside a single touch.

## Naming it

`ios/scripts/touch-log keep` writes the simulator's lines while the tests run,
and `touch-log name` reads them against the results:

- a failed test with a lost touch between its start and end is named, with the
  time and the number of refused events;
- every run says how many of its touches were lost, 0 included, so we get the
  rate we don't have.

It needs both kinds of line, because a healthy touch can log something close
("already have a main display digitizer"). It says a touch was lost in the test,
not that the test failed because of it. The test still fails.

CI prints this in the job's summary. A local run prints it when a test failed.

## Repeating it

A second change: the tests read the same file while they run, through
`TEST_RUNNER_DIALED_TOUCH_LOG`, and repeat a lost tap or swipe once. The rules
are in its own section when it is built.

## Rejected

- **Reading the log from the result bundle.** Only a failed run has one, so
  nothing could be counted, and the tests could not read it.
- **Running a failed test again.** It hides a real fault in the app as easily
  as this one.
- **A harmless first tap.** Others tried it, and touches are lost later too.
