# Design: 472 main's full Mutation run, once a night (`nightly-mutation`)

> Wave 35, lane 33a. #2370 (owner, 2026-12-26). Changes when main is measured,
> not what a PR must pass.

## Problem

Main's full Mutation run started on every merge. One run is about 77
runner-hours, and main's were 37% of all runner time in the 24 hours to
2026-12-26, so required checks and deploys waited behind them. It caught about
one survivor in 44 PRs, and newer merges already replaced waiting runs.

## When main is measured

| start               | when                                                                                | measures nothing when                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `schedule`          | 04:17 UTC: 10:17 PM US Central in winter, 11:17 PM in summer. About four hours long | main has not moved since a green run whose reports last two more days                                                                         |
| `push`              | a merge that changes a path in `mutation.yml`'s `on.push.paths`                     | only the lockfile changed since the last run, and neither the dependency digest (a PR's seed) nor the guardrails fingerprint (a local gate's) |
| `workflow_dispatch` | by hand, before a TestFlight build and the public launch                            | never                                                                                                                                         |

`scripts/main-mutation-due.sh` decides, and the run's summary says which and
why. Any doubt measures. The lockfile check is there because 7 merges in the week
to 12-26 changed the lockfile, and a linter bump leaves every seed good.

A main that stands still is measured again before its reports expire (seven
days). Otherwise every later night would skip and every PR would run cold.

## What had to stop asking for a `push`

- **`main-mutation-runs.sh`**, which both seeds, the shard picker and the deploy
  decision read: main's runs are now `schedule`, `push` and
  `workflow_dispatch`. The event is still checked, because a fork's branch can be
  called `main`.
- **The fingerprint, digest and upload steps, and `main-status`**: they ask for
  `github.ref == 'refs/heads/main'`, which no pull request has, so a new event
  cannot be missed. A run by hand on a branch uploads nothing.
- **The 24-shard limit**: every event but a pull request.
- **The red-main issue**: anything but a pass is red, so a night cut short
  opens it. A run that skipped measured nothing, so it closes nothing.

**Concurrency.** GitHub keeps one waiting run a group and a newer one replaces
it, so each event has its own group. `queue: max` would keep one group and lose
nothing, but it cannot be combined with cancelling PR runs, and actionlint 1.7.12
rejects it. The cost: two of main's runs can overlap (48 shards for the account's 40
runners), and an older one that finishes last has the last word on the issue
until the next night.

## What is given up

A survivor a PR could not see is found the next morning, not some hours after
its merge, and until then PRs are seeded from a report up to a day old. A PR
re-tests what changed since that report in the shards it runs. Measured after a
week, as #2370 asks.

## Contract touches

None: no schema, routes, bindings or screens. `mutation.yml` is the owner's
grant on #2370.

## Test plan

All vitest. Each new case of the seeds, the picker step and the workflow fails on
the old workflow and scripts, but for the three where a stub cannot tell.

- `test/scripts/mutation-seed.node.test.ts`: a run each event started seeds a
  PR's shard, a Dependabot PR's, the picker and the local gate, and a fork's does
  not.
- `test/scripts/main-mutation-due.node.test.ts`: each skip, each reason to
  measure, each doubt; the path list against `vitest.config.ts` and the picker.
- `test/scripts/mutation-scopes.node.test.ts`: due runs every shard, a skip none.
- `test/architecture/workflow-floor.test.ts`: the triggers, the groups, and no
  condition only a push passes.

## Open question

**A night GitHub never starts.** It may drop a scheduled run under load, and a run
that never started cannot report itself. A check in its own small workflow each
morning would open the red-main issue when main moved and no report is newer
than a day. It needs the owner's grant for a new workflow file, so it is not here.

Closes #2370.
