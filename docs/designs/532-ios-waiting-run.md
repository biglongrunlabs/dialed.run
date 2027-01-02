# Design: 532 a run keeps its place while it is open

> #2266, two faults in design 416's run store. No screens, no words.

## Problem

A finished run waits 12 hours to be logged, or until its verdict once it has a
kit. Two things break that for a runner who has the run open:

1. **The 12 hours end while they are in the flow.** The next look at Apple
   Health drops the run, and the store drops the server's id for it. A kit
   attached then reaches the server but finds no run to mark, so closing before
   the verdict loses the run from the list. A distance typed then is not sent
   at all, and the flow closes as if it were done.
2. **A late answer undoes a kit just attached.** `refresh()` asks the server,
   the runner attaches a kit, and then the old answer lands and takes it off.
   The run opens at the kit step again, until the next answer.

## Approach

**A run is held for 12 hours more, out of sight.** `HealthIntake.held(at:)` is
`ready(at:)` and those runs. `take` keeps what is held, and `PhoneRunStore`
keeps its facts, the server's id among them, for as long.

| for a run past its 12 hours, with no kit | before  | now                          |
| ---------------------------------------- | ------- | ---------------------------- |
| in the list, or on the Feed's line       | no      | no                           |
| opened from a notification               | no      | no                           |
| asked about at the server                | no      | no                           |
| a distance sent from an open flow        | dropped | sent                         |
| Try again in an open flow                | closes  | goes on with the run         |
| a kit attached from an open flow         | lost    | back in the list, to verdict |

What the runner sees changes only for one who already had the run open. What
Health said of a run nobody logged stays on the phone for up to 24 hours, not 12. It is in the same file, out of backups, and goes at sign-out as before.

**Try again goes on with a run that opened.** The store's `open` answers
nothing past the 12 hours, which the flow reads as done. `StoredRun`, which
lives as long as the flow, remembers that the run opened, and then asks for it
through `send`. A run already sent is not sent twice.

**Each run counts what the runner did to it here.** `attached` and
`savedVerdict` add one. An answer asked for before the latest is dropped, and
the next one is the server's word again. `era` does the same for hiding and
forgetting.

The issue proposed holding the run in `HealthIntake` alone. That is not enough:
the facts went at 12 hours too, so the run came back with no server id, and a
verdict given on the website would never have cleared it.

## Contract touches

Schema, routes, bindings, `/v1`, `ios/project.yml`, the kept files' format:
**none**.

## Test plan

`swift test`, each failing on main first:

- `OpenRunTests`, through a real `RunIntake` with fakes at the edges: a kit
  just after the 12 hours, and a website verdict after it; a distance typed just
  after them; a run nobody came back to; an answer asked for before a kit, and
  before a verdict.
- `StoredRunTests`: Try again just after the 12 hours, before a distance is
  sent, after one is, and after the kits did not load.
- `HealthIntakeTests`: held for as long again, and no longer.

## Issues

- Closes #2266.

## Open questions

None.
