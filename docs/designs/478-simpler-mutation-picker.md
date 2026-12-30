# Design: 478 the Mutation picker keeps only what it knows (`simpler-mutation-picker`)

> Wave 35. Owner, 2026-12-27. Replaces rule (f) and the "every shard runs" list
> of design 360, rule (g)'s guesses in design 465, and all of design 476.

## Problem

The picker chooses which of the 48 Mutation shards a PR runs. Where it was not
sure, it ran all 48. To be sure more often it read paths out of string literals,
globs and computed imports, and each false match needed another special case. It
had grown to 1,163 lines, and over half the PRs measured below still ran every shard.
Main now has a full run each night behind the PRs (design 473).

## The rule

**A shard runs when an import or main's report ties the PR's diff to it.** The
cases, (a) to (e), are at the top of `scripts/mutation-shards/select.ts`. A shard
with no report to read still runs.

**A change nothing is known of adds no shard.** What the rest of the diff keeps
still runs, and main's nightly run measures the rest.

**Every shard still runs for `EVERY_SHARD`**: Stryker's, vitest's and
`mutation.yml`'s settings, and four things no file imports that can change many
verdicts: `tsconfig`, `test/wrangler.test.jsonc`, the migrations, and the two setup
files with what they import outside `src/`. So does a dependency change that leaves no matching report. The picker's
own files no longer do: they decide what runs, not any verdict.

## Measured before the change

Both rules were asked of the last 75 merged PRs (12-23 to 12-27), "before" being
design 476's. Three had no usable main report, so both keep all 48. The other 72:

|                                | before | after |
| ------------------------------ | ------ | ----- |
| shards                         | 2,223  | 1,188 |
| runner-minutes a PR            | 814    | 478   |
| runner-minutes a PR, newest 37 | 598    | 477   |
| PRs that run all 48            | 39     | 9     |

Each shard is priced at its median time on these PRs.

**No miss found in the 1,038 shards dropped, over 33 PRs.**

- 1,001 have a main report from before and after the merge. No mutant in them went
  from killed to survived.
- 840 had run on the PR itself. Two were red, for a survivor main already had.
  Green says little alone: in a sample of 80, those runs re-tested 1.2% of their mutants.
- **Four could not be judged**: three of #2314's and one of #2180's.

**Main's kill records** (`mutation-picker-proof.ts`, run 52018512998): 129,556 pairs
of a file and a kill by a test that imports it, none outside the kept shards. A
first version did not follow a data file a test imports, and failed this for
`openapi/v1.json` and `package.json`.

**The limit.** Such a change is rare: one in all 638 pairs of consecutive main
reports, in a shard the new rule did not drop. This shows misses are uncommon,
not that there are none.

## What it cannot see

- **A test that reads a file by name.** 28 test files that read the disk have 2,451
  of main's 51,409 kills (4.8%).
- **A test that starts a program.** 23 files, 3,403 kills (6.6%). The two can overlap.
- A module loaded by `import.meta.glob` or a computed path, ESLint's own load of
  its config, a stylesheet, and what a deleted helper was for.
- A deleted test that main's report does not know, because it was added or renamed
  since: nothing says what it covered.
- A lowered pin in `static-budget.json`. No shard runs to hold it to its count.
- A file in `public/` that a browser test fetches. `npm test` runs that test on every
  PR.

A miss there shows the morning after the merge, as the "Mutation is red on main"
issue. Recording the files each test opens would cover the first and not the
second; not built, since no miss was found for it to catch.

## Approach

`select.ts` holds the rule, `graph.ts` the imports and nothing else, `docs.ts` asks
only whether a doc is imported, and `literals.ts` is gone.

## Contract touches

None. It changes CI only.

## Test plan

`test/scripts/mutation-shards.node.test.ts` (vitest, `node`): each path that keeps
every shard, near ones that must not, and an unsure change beside a known one keeping
the known shards. `mutation-picker-proof.ts`, by hand, on main's kill records.

## Open questions

None.
