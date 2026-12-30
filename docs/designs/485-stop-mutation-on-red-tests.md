# Design: 485 a failed test job stops Mutation (`stop-mutation-on-red-tests`)

> Wave 35, lane 33a (owner, 2026-12-27). Changes what a failed PR costs, not
> what a PR must pass.

## Problem

When a pull request's "Lint, typecheck, test, build" job fails, it cannot merge,
but its Mutation run carries on for hours. From 12-21 to 12-27 that was 36,376
runner-minutes after the failure, 22% of all pull requests' mutation time, and
32,138 of them were on Dependabot's. Other PRs' required checks wait for those
runners.

## Approach

One job in `ci.yml`, `stop-mutation`. It needs the test job, runs only when that
job's result is `failure`, and cancels the Mutation run.

- **Which run.** `mutation.yml`'s runs for the PR's head commit that are not finished
  and that name this PR and no other. So never main's, a newer push's or another
  PR's. None found, or one that finishes first, is not an error.
- **Not e2e.** From 12-20 to 12-27 the test job failed 62 times and passed when run
  again on the same commit twice. e2e does so far more often.
- **Permission.** Only this job has `actions: write`. It checks nothing out and runs
  no code from the PR. A Dependabot run may have it: `pr-cache-cleanup.yml` asks for
  the same on `pull_request`, and Dependabot's own runs get it. A fork's token cannot,
  so the job skips there.

## What a person sees

The required `Mutation` check stays red, because a cancelled shard is not a pass, so
the PR cannot merge. Its own message still says a scope did not reach 100:
changing that means changing `mutation.yml`, which starts main's full run. The
reason is a notice on the CI run, from the job "Stop Mutation when the tests fail",
with the command to re-run.

A new push starts a new Mutation run. When the tests pass on a re-run instead,
someone re-runs Mutation: `gh run rerun <id> --failed`. That restarts the cancelled
shards and keeps the finished ones (145 of 145 cancelled jobs in the week's
failed-only re-runs).

## Contract touches

None. `.github/workflows/ci.yml` is protected (owner's yes, 2026-12-27).

## Test plan

`test/scripts/stop-mutation.node.test.ts` (node) runs the step from the workflow
against a stub `gh`: each unfinished state is cancelled; a finished run, another
commit's, another PR's and one shared by two PRs are left alone; none found, finished
first, a refused cancel, a failed list. It also pins the job's condition and permission.

What it cannot show is GitHub accepting the cancel. The first PR whose tests fail
after the merge shows that.

## Open questions

None.
