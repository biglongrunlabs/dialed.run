# Design: 518 Steady screen tests (#2434)

## Problem

One failed screen test turns the whole iPhone check red. In the 100 runs of
`ios.yml` counted on #2434, 8 attempts failed, and 6 of those were a test's
fault: it assumed that the machine keeps up. A slow runner is normal, so a test
has to hold on one, and still fail when the app is wrong.

## Approach

**A test says how long, how fast, or which limit.** One ast-grep rule,
`ui-test-states-its-time`, refuses three things in `ios/UITests`:

| refused                        | instead                                |
| ------------------------------ | -------------------------------------- |
| `pinch(withScale:velocity:)`   | `pinch(to:lasting:)`, in `Pinch.swift` |
| a drag with no speed           | the call that takes `withVelocity`     |
| a number as a wait's `timeout` | a limit named in `Waits.swift`         |

Every place it found is changed in the same pull request. It replaces
`ios/scripts/share-waits`, which looked for some of the same waits when someone
remembered to run it. The rule cannot see everything: a drag at 2,000 points a
second states its speed, and is still quick (#2433).

**The app and the test tell each other, where one had to guess.** Only a
stubbed Debug build does this, in `DialedDebugHooks`:

- The app says that the feed was read (`TestSignal`, a Darwin notification).
  Three tests gave a reload that must change nothing on screen three seconds. A
  slower one was checked before it had happened, so the test could pass wrongly.
- The test says that a page has waited for too long, and that the website is
  clear (`TestOrder`, a file in a folder of the simulator's). The app's own ten
  seconds begin at launch, so a slow start used them up before the test looked
  (#2432). A file, because listening for a notification takes raw pointers,
  which the packages' strict memory safety refuses.

**Two tests that could pass or fail by luck.** The brackets are compared over at
least ten shots, where one slow shot used to pass for stillness. A test that
signs in waits for Password to have the keyboard before it types.

## Contract touches

- Schema, routes, bindings, queues, crons: **none**.
- `guardrails.config.json`: one entry for each line of the new rule (owner,
  2026-12-29).
- No screen changes. A Release build has none of the hooks.

## Test plan

- The changed screen tests, on one simulator: they are their own proof that each
  signal arrives, because a wait for one that never comes fails.
- `SignInJourneyTests` and `WebsiteJourneyTests`, against the local Worker.
- The rule, over all of `ios/UITests`: nothing found.
- Old against new by turns, 30 runs each on a Mac kept busy, with no retries. It
  runs after this ships, and the counts go on #2434.

## Issues

- Closes #2432.
- #2434 stays open: the repeated runs, #2433, the long press taken as a tap, and
  the rest of its list. A wait that looks at once is a pull request of its own.

## Open questions

None.
