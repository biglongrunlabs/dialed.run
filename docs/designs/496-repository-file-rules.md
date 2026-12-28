# Design: 496 rules about workflows, hooks and tool config (`repository-files`)

> #1592, parts (a), (b), (c), (d) and (f). Bugs it would have caught: #48,
> #968, #1015, #1268, #1778.

## Problem

A rule about CI or the local gate lives only as YAML, shell or JSON. Nothing
runs it until the day it matters: the deploy a newer push cancels, the API
error that fails a job which could have gone on.

## Approach

Node tests that read the files. Workflows and hooks are read, not edited.
Each test names what it found first, so an empty scan cannot pass for a clean
one, and holds made-up files with the old bug in them.

| part | file in `test/architecture/` | holds                                                               | hits on main            |
| ---- | ---------------------------- | ------------------------------------------------------------------- | ----------------------- |
| (a)  | `deploys-finish`             | no deploying job sits under a `cancel-in-progress` main can trigger | 0                       |
| (b)  | `gh-reads`                   | each GitHub read is listed: it falls back (with a test) or it stops | 1, fixed here           |
| (c)  | `mutate-entries`             | each path in `mutate` matches a file; no bare `stryker run`         | 1 stale path, harmless  |
| (d)  | `hooks-take-the-lock`        | a heavy command in a hook runs under `guardrails lock`              | 0                       |
| (f)  | `check-scripts-reach-ci`     | each check-named package script runs in a workflow                  | 2: #1778, and one local |

- **(b) is a list because the shell cannot say.** `set -e` ends a step on any
  failed read, which is right for a job that decides a merge and wrong for one
  that looks for a head start. A new read fails the test until it is listed.
- **(c) differs from the issue.** Read as one glob, 35 of 48 entries match
  nothing: they are comma-joined on purpose, one entry to a CI shard. So the
  test splits an entry as `--mutate` does, and holds that nothing runs Stryker
  without `--mutate`.
- **(f) counts workflows only, not hooks:** a hook can be missing from a
  checkout. `format:check` stays listed until #1778 lands.

**The fix.** `scripts/mutation-main-alert.sh` read the failed shards under
`set -eu`, so an API error there meant no alert for a red main. The list is a
detail: the alert is now raised without it.

`shell-commands.ts` is the shell reader `main-runs-lister` already had, shared;
`workflow-jobs.ts` splits a workflow into its jobs.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens implemented: none

## Test plan

The five tests above, all in the `node` project because they read the disk, and
one case in `test/scripts/mutation-main-alert.node.test.ts` for the fix.

## Issues

- Relates to: #1592. Part (e), a child process that spreads `process.env`,
  needs an ESLint grant and is left there, as is (g), one runner-image pin.
- Opens: none

## Open questions

None.
