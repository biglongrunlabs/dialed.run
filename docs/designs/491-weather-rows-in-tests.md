# Design: 491 test readings come from one builder that keeps the writer's rule

## Problem

The shared weather cache has one writer, and it stores an hour only once that
hour has settled: its end plus two hours (D-156). Tests and e2e specs inserted
rows of their own, 14 inserts in 13 files, with no such rule. A reader could
pass its tests against a reading production never holds: the Conditions
consensus did (#1354), and so did a reader that asked for an hour the writer
never fills (#1370).

## Approach

**1. One builder**, `insertObservation` in `test/weather-rows.ts`, for the
worker tests and the e2e specs alike. It throws for an hour that has not
settled at the test's clock, and sets the source and the fetch time itself, as
the writer does. It returns the insert unsent, so a spec can chain what a cell
already there should do.

**2. The rule is the writer's own**, `settlesAt`, not a copy. It moves out of
`attach.ts` into `src/modules/weather/settles.ts`, unchanged: e2e specs run in
Node, where `attach.ts` can't load, because it reaches `cloudflare:workers`.

**3. The test's clock** is the real one, or a faked one, unless the test hands
its reader a moment of its own. The consensus tests do (`NOW`), so they pass it,
and their runs move from one hour before it to `SETTLED_AGO`, three hours.

**4. A scan**, `test/architecture/weather-rows.node.test.ts`, fails any other
insert in `test/`, `e2e/` or `acceptance/`. One file keeps a raw insert, with
its reason: it checks that the migrated table refuses a second row.

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: **none**. Nothing a runner sees changes.

## Test plan

- worker: the rule at its edge, and the row the builder writes
  (`test/weather/settles.test.ts`); the audit's dense seed holds no unsettled
  hour, since only a capture would insert it.
- node: the scan, with planted inserts it must find and lines it must leave.
- e2e: the specs whose runs moved to a settled hour, transcripts unchanged.

## Not covered

- A second production writer into the cache (the issue's comment): that scan is
  the single-owner door test's, under #1565.
- The scan reads names, so a renamed import of the table passes it.

## Issues

- Closes: #1363.
- Opens: none.

## Open questions

None.
