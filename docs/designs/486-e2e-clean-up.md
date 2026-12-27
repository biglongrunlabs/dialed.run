# Design: 486 e2e specs clean up after a timeout, and after a repeat

## Problem

Many e2e specs removed their seeded rows in the test's own `finally`.
Playwright never resumes a test that times out, so that `finally` never runs,
the rows stay, and one slow test reads as several failures (#2150). Separately,
an unreadable file leaves an `import_failed` and an imported run a
`kit_reminder`, and no clean-up removed either, so later tests, and every
repeat under `--repeat-each`, heard "Notifications, # new" on the bell (#1770).

## Approach

**1. An `afterwards` fixture** in `e2e/support/a11y.ts`, beside the fixture
every app spec already imports `test` from. `afterwards(() => removeSeeded(rows))`
registers a clean-up, and the fixture's teardown runs them, last registered
first; one that fails stops none of the others, and fails the test. A teardown
runs after a timeout, on a timeout of its own. It runs before the end-of-test
accessibility checks, as the `finally` did, so no transcript changes for it.

A fixture and not a file-level `test.afterEach`: the clean-up closes over the
test's own ids, so nothing moves to module scope, and a spec whose `test` lacks
the fixture fails to compile rather than cleaning nothing.

**2. The call goes right after the last thing it reads is declared**, before
the seeding where the ids are made first. A test that stops halfway through its
seeding is cleaned up too, which a `try` below the seeding missed.

**3. A codemod made the change** (not committed: it has no second use). It
refuses a site unless the `try` is a test body's last statement, has no
`catch`, removes seeded rows, and moves no name into a clash. A second run
changes nothing.

**4. #1770**: `unseed` in `logging-fixtures.ts` also removes the notifications
about the imports, runs and entries it removes, as `removeSeeded` does for the
feed's. Transcripts that recorded the leftover "# new" lose it.

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: **none**. Tests only.

## Test plan

- e2e (the fixture's own spec, `a11y.spec.ts`): a clean-up that fails fails
  its test, and the others still run, last registered first. Only Playwright
  runs a fixture. The timeout itself is proved by a throwaway probe: a test
  Playwright times out can't be marked as expected.
- e2e: the whole suite on the dev server, and the specs of #1770 with
  `--repeat-each=3`.

## Issues

- Closes: #2150 (which covers #1770).
- Opens: none.

## Open questions

None.
