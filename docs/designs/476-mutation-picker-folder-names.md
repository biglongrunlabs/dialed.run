# Design: 476 a folder a file only takes off a path is not one it reads (`mutation-picker-folder-names`)

> Wave 35. #2371. Amends rule (f) of design 360.
>
> **Replaced by design 478**: the picker no longer reads string literals.

## Problem

An edit to `src/modules/account/open-source-list.json` ran all 48 Mutation
shards. One of them tests code that reads the list. Rule (f) counts a changed
file that is not code as a change to every file with a string that names it, and
a folder's name counts for all that is under it. Two files name `src/` and open
nothing by it:

- the picker, `scripts/mutation-shards/select.ts`, compares paths with `"src/"`.
  A data file there so counted as a change to the picker, which runs every shard.
- `test/architecture/source-text.ts` holds `.replace("src/", "")`, to print a
  shorter path, and many tests load it. That alone kept most shards.

## The rule

**A folder does not count when the file takes it off a path**: the first argument
of `.replace` or `.replaceAll`, ending in `/`, with an empty string written out in
its place. What is left no longer names the folder, so the file opens nothing by it.

**Everything else still counts**, a prefix a file filters by (`startsWith`,
`includes`) above all: a test may walk the tree and keep what is under it. So does
a folder put _in_ (`contrast.dom.test.tsx` builds a path so, and reads it), one
swapped for another, and a file's own path.

**The picker compares with a pattern, `/^src\/./u`, not with a string.** The rule
cannot excuse its `startsWith`, for the reason above. `select.ts` is pure: it is
handed the changed files and the graph, and opens nothing.

## Why it is safe

Asked of each of the 3,991 files on main at 00a859e77, changed and deleted, with the
reports of run 52018512998, the answer changes for these and no other. None grew.

| file under `src/`                                                        | shards before | after |
| ------------------------------------------------------------------------ | ------------- | ----- |
| `modules/account/open-source-list.json`                                  | 48            | 9     |
| `styles.css`                                                             | 48            | 12    |
| `ui/a11y.css`, `ui/motion.css`                                           | 48            | 41    |
| `ui/fonts.css`, `ui/ink.css` (deleted)                                   | 48            | 41    |
| `ui/tokens.css` (deleted)                                                | 48            | 42    |
| `modules/ops/public-web/og/card-faces.json`, and `fonts/OFL.txt` deleted | 48            | 43    |
| `lib/contracts/profanity-words.txt`                                      | 48            | 46    |

**What the dropped tests open.** The picker no longer asks 18 tests about one or
more of these files. Each was run with every file it opens recorded, Vite's own
reads included. None opened a file it was dropped for. Two controls, one in
happy-dom and one in workerd, show the record catches such a read.

**The backtest** (design 360's, a one-off script), over all fifteen pairs of six
main runs from 3e968b24e to 5b8aa8bcd. No shard the new rule skips has a mutant
whose detection changed.

- The list is the only data file of `src/` that changed in that time. It is in
  eight pairs. In six, the new rule skips 37 to 39 shards that both runs report,
  and 238,298 comparisons of a mutant between two runs show no change.
- In the other two, and in the pair without it at the same age, the picker keeps all
  48 either way: a test then loaded a computed path (#2315). They show nothing.
- The other nine files did not change, so for them the check above is the proof.

What a PR skips, main's nightly run still measures (design 473).

**The gap.** A test that lists the tree without naming a folder, and loads one of
these files, was asked before by accident. The rule no longer asks it. None does today.

## Approach

- `scripts/mutation-shards/graph.ts`: `isTakenOff`, beside `isIgnoredByWatch`.
- `scripts/mutation-shards/select.ts`: `SHIPPED`.

## Contract touches

None. It changes CI only.

## Test plan

`test/scripts/mutation-shards.node.test.ts` (vitest, `node`): the two forms that stop
counting; eleven near ones that must not; and on this repository's own graph, that
the list is neither a change to the picker nor named by `source-text.ts`.

## Issues

Closes #2371.

## Open questions

None. A stylesheet Vite loads and no code imports still runs every shard, because
it is not in the import graph. That is another rule, left alone.
