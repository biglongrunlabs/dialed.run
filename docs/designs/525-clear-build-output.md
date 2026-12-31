# Design: 525 clear a worktree's build output (#2374)

## Problem

Worktrees fill the development Mac's disk: 0.1 GB was left on 2026-12-30.
An iOS worktree that has been through a gate holds 6 to 9 GB of Swift
`.build` folders and 1.3 GB of `node_modules`, and nothing clears either
when the lane parks. A parked worktree should take less than 500 MB.

## Approach

**`npm run worktrees:clear [-- --yes] [--node-modules] [--results] [<worktree>]`**
(`scripts/worktrees-clear.sh`, POSIX sh beside `worktrees-prune.sh`). The
worktree is the one it runs in, unless one is named. Without `--yes` it lists
each path with its size and removes nothing.

- **A fixed list, never "everything ignored".** `git clean -X` would also
  take `.dev.vars*`, local databases and the gate's records in
  `.guardrails/state`, and it skips the git checkouts inside each `.build`.
  The list: every `ios/**/.build` and `ios/**/DerivedData`, the builds in
  `ios/.derived`, `dist` and `.stryker-tmp`. `node_modules` only with
  `--node-modules`.
- **A run's results are not build output.** Demo videos, simulator results,
  transcripts and the reports of Stryker, Playwright and Vitest are listed as
  kept, with sizes, and go only with `--results`. So does anything in
  `ios/.derived` that the script does not know.
- **Ignored only.** A path goes only if git ignores it and tracks nothing in
  it. A symlink is left alone.
- **Kept:** `ios/UITests/Scratch`, and `ios/.derived/lane.env`, the only
  record of the lane's simulator. A parked lane can carry on; `lane-down`
  still removes both.
- **It refuses while a process runs there:** one whose working folder is in
  the worktree, or whose command line names it. Its own ancestors (the
  shell, npm, the agent's session) and its own pipeline don't count. It
  refuses too when it cannot list processes, and in the primary checkout.

**A low-disk warning.** `lane-up`, and the two commands that run tests on a
simulator (`test-screens`, `test-hosted`), print one `WARN disk:` line under 15 GB free,
with the command that helps. It warns and never stops a run.

**Lane instructions** (`ios/CLAUDE.md`, `docs/workflow.md`, the wave
skill): clear when a lane parks; remove the worktree when its PR merges.

**A shared npm install holds up, and is a change of its own.** An APFS clone
(`cp -cRp`) of a finished worktree's `node_modules`, same lockfile, took 28 s
and 15 to 20 MB of disk, not 1.3 GB (2026-12-31, two tries). `npm ls` is
clean in it, this branch's tests ran on it, and a write in the clone left the
source as it was. The shared Swift scratch path waits for a quiet Mac.

## Contract touches

None: no schema, route, binding or screen. `package.json` gains one script.

## Test plan

Vitest, `node` project, on the throwaway machine of `ios-machine.ts`:

- a dry run lists each path with its size and removes nothing;
- `--yes` removes the list and keeps source, edits, `lane.env`,
  `ios/UITests/Scratch`, `.dev.vars`, `.guardrails/state`, `node_modules`;
- `--node-modules` takes that too; results are listed as kept, and go only
  with `--results`;
- a listed path that is tracked, not ignored, or a symlink, stays;
- it refuses for a process in the worktree, for one that names it, when
  processes cannot be listed, and in the primary checkout;
- the warning shows under 15 GB, not at 15, and the run goes on.

## Issues

- Part of #2374, which stays open for the command that clones the npm
  install, and the shared Swift scratch path.

## Open questions

None.
