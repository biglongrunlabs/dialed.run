# 492: the lint rules' tests stay out of Stryker's runs

**Change.** Under Stryker, vitest's `node` project leaves out `test/eslint/**`
and `test/lint/**`. `npm test` and CI's test jobs run them as before.

**Why.** Mutation jobs have been losing their runners. In all four lost jobs
whose logs kept a test process's last output (`lib/dates` twice,
`lib/contracts/age` and `lib/contracts/products` once each), a process that
was stopped had just run `test/eslint/measures-door.node.test.ts`, for 34 to
61 seconds. In the first three it was the process that was killed (SIGKILL).
In `products` it was one stopped with SIGTERM as the job shut down, and the
killed process's output shows only an ordinary test. `measures-door`
builds the typed program of the whole repo. In a runner test on 2026-12-27,
one Stryker process went from about 1.5 GB to 4.1 GB and back to 1.8 GB in
the first 45 seconds of its first suite run. Four run at once on a 16 GB
runner, and each static mutant starts a new run of the suite with its slowest
tests.

Measured on 2026-12-28 on a Mac, one file at a time, twice each, in one
process with one thread, as Stryker's vitest runner does it:

| test file                          | before | peak    | 15 s after |
| ---------------------------------- | ------ | ------- | ---------- |
| `test/eslint/measures-door`        | 422 MB | 2479 MB | 499-555 MB |
| `test/eslint/run-zone`             | 408 MB | 2425 MB | 514-560 MB |
| `test/lib/unit-contract` (no lint) | 427 MB | 635 MB  | 593-608 MB |

Both lint tests measured take about 2 GB while they run. The others load the
same program, so leaving out the slowest alone would not help. That four at once is what ends a runner
is inferred from this and from the logs. It has not been shown on a runner.

**What it costs in kills: none found.** No mutant is exempted and no
threshold moves. In main's run 52075820580 (47 of 48 shards, 50,776 mutants)
these tests are the recorded killer of six mutants, all in the unit lists of
`src/lib/contracts/profile.ts`. The 48th shard, `lib/contracts/products`, gave
no report, and in an older one they are the recorded killer of many more in
`measures.ts`. So both were run with these tests left out:

- the six are killed by `test/lib/unit-contract.test.ts`;
- all 420 mutants of `measures.ts` and `temperature.ts` are killed by
  `test/lib/**`, the golden vectors' test and
  `test/call/screen/tab-words.test.ts`.

Stryker 10.1.1's `--testFiles` cannot answer this: with it, a mutant in a
value built at load is never switched on, and always survives. The runs
narrowed vitest's `include` instead.

**Precedent.** The `acceptance` project is left out under Stryker the same
way (design 282).

**Alternatives.**

- Three processes instead of four leaves less room to spare and makes every
  shard slower; it stays available if this is not enough.
- Linting a small sample project instead of the whole repo would make the
  tests light everywhere. It means changing up to 12 test files, and they
  would no longer check the rules against the real code.
- Bigger runners would have the room, but they are paid, and each job would
  still spend time and memory on tests that, as measured above, kill nothing
  the other tests miss.

**Test.** `test/architecture/lint-tests-outside-stryker.node.test.ts` fails if
a test that lints is added outside the two folders, or the exclusion goes.

**When it merges.** `vitest.config.ts` is one of the files every shard runs
on, so the PR runs every shard and the merge starts a full run on main.
