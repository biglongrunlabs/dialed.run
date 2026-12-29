# Design: 515 a date label takes its zone as a required argument

## Problem

The day and time labels in `src/lib/dates.ts` took `timeZone?: string`, and a
call that named no zone drew the day in UTC. `dialed/run-zone` (design 338)
sees a zone read outside its door. It cannot see a call that passes nothing.
Three such calls reached a runner's screen (#1842):

| site                                          | on main today                |
| --------------------------------------------- | ---------------------------- |
| the verdict backlog's "Same as Sat, Aug 29?"  | fixed (#1609)                |
| the correction sheet's "You sent … on Aug 29" | fixed (#2292), with its test |
| Find a runner's "41 runs · since Oct 2026"    | **still in UTC, fixed here** |

## Approach

**The type is the check.** Every exported label, `runDayOf`'s `format`
included, takes `timeZone: string | undefined`. Leaving it out is now a type
error. Passing `undefined` still means "none known, read as UTC", because a
runner may have no zone yet.

**A caller that means UTC passes `utc()`,** which `lib/dates` exports (a
function, since a mutated file builds nothing at module scope, design 373): 36
calls on the Desk and in the operators' and the removal receipt's emails.
What they draw does not change. The issue suggested the text `"UTC"` at each
call. A zone `Intl` refuses is read as UTC, so a misspelt text would draw the
right day and no test could tell: each call would also hold a mutant nothing
can kill. With one function, which the fallback reads too, a wrong value
fails the suite.

**Find a runner reads the month on the viewer's clock.** The time is when the
first shared kit was shared, not when a run was run, so `ViewerZone`'s rule
holds (R-96 (3), D-226): the viewer's place's zone, then the browser's, then
UTC. The route loads it with `viewerZoneFn`, as Blocked runners does. It is
one more server call as that page loads, 4 statements in 2 round trips (its
own sign-in check, then the zone), so `e2e/query-baseline.json` is recorded
again.

**A stale reason goes.** `ops/desk/gave-up.ts` said a run carries no zone of
its own. It does; the Desk reads in UTC by rule.

## Contract touches

Schema changes, new route files, bindings, queues, crons: **none**. Screens:
Find a runner (E2), the month alone. No wording changes.

## Test plan

- `test/modules/feed-profiles.dom.test.tsx` (ui): a kit first shared at 8 PM
  on October 31 in Chicago says "since Oct 2026" to a viewer there, and "Nov"
  to one with no zone.
- The type check holds the rest. The label tests in `test/lib/dates.test.ts`
  name their zone.

## Issues

- Closes: #1842.
- Opens: none.

## Open questions

None.
