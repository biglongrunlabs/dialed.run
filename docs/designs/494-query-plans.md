# Design: 494 Every statement the worker tests send is explained (`query-plans`)

> #1338. Amends design 305's row for it.

## Problem

D1 bills the rows a statement walks. About 30 tests read a query plan, one
query at a time, so a read nobody thought to check can walk a whole table and
pass. A test's tables are too small for it to show.

## Approach

`test/platform/query-plans.ts`, called from the worker setup file as
`refuseLikeR2` is, records each distinct statement a test file makes `src/`
send, with its values. When the file ends it runs `EXPLAIN QUERY PLAN` on each
and fails on a full read of a table that `known-scans.ts` does not list.

- **Who sent it** is read off the stack, which V8 rebuilds across an await. A
  test's own reads are left alone: it reads whole tables to see what is in them.
- **The values matter.** `weather_status = ?` unbound proves nothing to SQLite,
  which then walks every run. Bound to `'pending'` it uses the partial index.
- **A full read** is `SCAN`, with an index or without (#884), and any
  `AUTOMATIC` index. A walk of a partial index is not one. Nor is
  `WHERE false`, which drizzle writes for an empty list.
- **Not under Stryker.** A mutant that drops a `WHERE` should be killed by the
  test that sees the wrong rows.

`known-scans.ts` has two lists: small tables, and reads that mean to walk one. A
new scan that needs an index gets the index, once the owner has said yes.

**What it cannot see:** a statement no worker test sends; a partial index that
itself grows large; the same SQL sent from a second place in one test file; and a
query returned from an `async` function rather than awaited, whose sender is
"an unnamed caller". Nor does it see an index that takes a read over from a better
one: a full index on `moderation_actions.action` did that to about seven, found by
listing every plan that used a new index. So that one is partial, and only a query
that writes its list out uses it.

## Two rules measured and not added

Both come from the issue's first comment. Each had to be wrong for fewer than a
third of what it found.

- **`LIMIT` with no `ORDER BY`:** 159 places, nearly all a lookup of one row by a
  unique key. Of the 11 that can return more than one row, six are sweeps that
  take what is left next time, three are Better Auth's own, and two are worth a
  look: `searchRunners` and `productsOfBrand`.
- **One statement per row:** about 75 queries ran five or more times from one
  line of a test. Most are the test's own loop. The app's own loops are capped
  jobs, where a row is a unit of work, or one batch. None is a list read, which
  the scaling tests already hold. The candidate in `quarantine.ts` is one batch,
  in a daily sweep.

## Contract touches

- Schema changes needed: eight additive indexes, in
  `0018_add_owed_read_indexes` (owner, 2026-12-27). They are a PR of their own.
- New bindings, queues, crons, routes, screens: **none**

## Test plan

- `test/platform/query-plans.test.ts` (worker): who sent a statement, what counts
  as a full read, the recorder end to end, the failure, and the two lists.
- `test/safety/stuck-photos.test.ts` fails under the check without the fix to
  `heldFlagsAmong`.

## Issues

- Closes: #1338, with the indexes.

## Open questions

None.
