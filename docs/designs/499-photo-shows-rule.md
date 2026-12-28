# Design: 499 whether a kit's photo shows is asked of `safety/rules` (`photo-shows-rule`)

> The last row of #1582, and the photo rule of #1601.

## Problem

A stranger sees a kit's photo only once it has passed screening. Its author sees
it whatever screening said, unless a copyright takedown holds it. The feed, a
kit's page, the photo route and the open web's copies each wrote those two
comparisons out: nine times in four files. All agree today. A tenth copy that
does not would show a photo nobody may see, or hide one its author may.

## Approach

`safety/rules` gains `publicPhoto()` and `photoItsAuthorSees()`, and the nine
sites use them. The SQL is the same, so nothing a runner sees changes.

`one-owner-rules` gains a row: outside `safety`, no code compares a photo's
screening status. One file may, with its reason: `missing-photo.ts` asks whether
a photo still waits for screening, not whether it shows.

Both join `DECISION_PREDICATES`, so lint holds a write to a photo rule its own
read asked. It finds nothing today.

## The door's limit

`safety/rules` exported 45 names, its whole budget. The two status words stay on
it, since the rest of `safety` writes them, so it is pinned at 47 (owner,
2026-12-28).

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: **none**

## Test plan

- worker: the row against the app's source, and code it must find and leave. The
  sites' own tests, unchanged, hold what each viewer sees.

## Issues

- Part of #1582: what the runs list and a run's page show when the weather can't
  be read is still open.
