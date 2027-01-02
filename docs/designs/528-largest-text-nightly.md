# Design: 528 A nightly run at the largest text size

## Problem

The screen checks can run at the largest text size, where a row can be cut off
or a control scrolled out of reach. No pull request runs them there: it would
take a second pass over the same screens on a GitHub Mac. So a screen that
stops fitting is found only when someone runs them by hand.

## Approach

`ios.yml` also starts on a schedule, once a night, from main.

- **What runs:** one Mac takes the suites that check a screen
  (`ios/scripts/screen-part largest`), with `DIALED_SIZE=ax5`. The packages,
  the hosted tests and the Release build are left out: main's push ran them.
- **When nothing changed** under `ios/`, `openapi/` or the workflow since the
  last green night, no Mac is used. Such a night counts as green, so it closes
  an issue that a re-run or a revert has put right.
- **A red night** opens the issue "The largest text is red on main", and a
  green one closes it. `scripts/mutation-main-alert.sh` does it, as for
  Mutation, and now takes the title. Each alert only ever finds its own issue.
- **Pull requests** are as before. Their required check is still `iOS`, and the
  night has a concurrency group of its own, so a push to main doesn't stop it.

Not chosen: the largest size on each pull request, which costs a Mac per push;
and a workflow file of its own, which would copy the job's 90 lines.

**Time.** On 2026-12-31 the five suites passed at that size on a Mac here, 69
tests in 37 minutes. GitHub's Mac took 1.6 times as long as that one on three
of them at the default size. With the build that is about 66 minutes, and the
job's limit is 90. If a night gets close to it, the tests in those suites that
check no screen go first: every pull request runs them at the default size.

GitHub starts a schedule late, often by hours, so the hour is a wish.

## Contract touches

- Schema, routes, bindings, API, screens: **none**
- Protected: `.github/workflows/ios.yml` and `scripts/mutation-main-alert.sh`,
  allowed by the owner on 2026-12-30.

## Test plan

- `test/scripts/ios-screen-part.node.test.ts`: the night's part is every suite
  that checks a screen, and the workflow runs it. The three parts are unchanged.
- `test/scripts/ios-night.node.test.ts`: after a red night with no change the
  next one runs again, so its issue stays open. A night skips only when these
  exact files have passed at night.
- `test/scripts/mutation-main-alert.node.test.ts`: the new title opens and
  closes its own issue and leaves Mutation's alone; the workflow gives that title.
- By hand: the night's suites at that size on a Mac here (all passed), and the
  alert with `DRY_RUN=1`.
- A schedule starts only from main, so the first night is the first full test.

## Issues

- Closes: none
- Opens: none

## Open questions

None.
