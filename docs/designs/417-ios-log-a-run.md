# Design: 417 Log a run, and opening a run from Apple Health

> Steps 2 to 5 of #1972 (FEAT-04a), over design 416's store. This is the
> screens' logic; their views follow in the same PR.
> Plan: `docs/ios/workplan/08-screens.md`, FEAT-04a.

## Problem

A friend finishes a run on their watch. The app has it (404) and keeps it (416),
and nothing shows it, asks for Health, or sends it.

## Approach

A logic package, `Features/Runs`, with one model a screen:

| piece         | what it is                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `LogRunModel` | Log a run: Health's offer, the page before each of Apple's two questions, and the list (round 72, item 10f) |
| `RunRow`      | a run in the list, in words. With no distance its duration is the heading (round 73, item 23)               |
| `StoredRun`   | in `Log`: a run of the store, as #1974's flow logs it                                                       |

- **A run is sent when it is opened**, not before. The kit screen starts at
  `.ready`, and the run's `step` says kit or verdict.
- **Apple Health is read as soon as it is allowed**, before the notification
  page. The first look sets where the runs start from.
- **Discarding a typed distance discards it.** The store keeps one only once the
  run is sent with it.
- **A distance is asked for before anything is sent.** `Distance(typed:in:)` is
  the website's rule, held to it by new golden vectors. A comma counts as the
  point, since the iPhone's number keyboard has one in much of the world.
- **Every number in the words is an answer's.** The day's limit comes with
  the refusal.
- **Words** are in `Copy/Runs.swift`. The notification's three move there.

## Contract touches

- Schema, routes, bindings, queues, crons, `/v1`: **none**.
- `ios/project.yml` needs `Runs` and `RunsFeatureUI` when the views come. It is
  the owner's file, so that is asked for then.
- Screens: `health-pre-prompt`, `runs-ready`, `first-run-wait`.

## Test plan

`swift test`, at 100%: `LogRunModelTests` (each state, the two questions in
order, a second press, a question Apple could not ask, a list that cannot be
read), `OpenRunModelTests` (each refusal, the distance's checks, a retry), and
`RunDayTests` for today and yesterday on days of 23 and 25 hours. With the
views: a screen test each, and a journey with a seeded Health workout.

## Issues

- Advances #1972.

## Open questions

Proceeding on these unless vetoed:

- **Setting up was cut short** after Health's question, as when the app was
  closed. Log a run then opens on the notification page, once.
- **Apple could not ask.** Our page closes, since Continue is its only way out,
  and Set it up can be pressed again.
- **A run with nothing left to log**, as when an old notification is tapped or
  its verdict was given on the web: the screen closes and says nothing.
- **Our own failure** when a run is opened has the website's "Our end failed. Try
  again in a moment." with Try again. Item 28 rules only the other three.
