# Design: 523 the live parts behind a run from Apple Health

> Part A of what is left of #1972 (FEAT-04a), over designs 379, 404 and 416.
> Part B switches it on. No screen changes here.

## Problem

The app has the rules for noticing a run (404), the phone's store of runs to
log (416) and the screens. Three of the edges they lean on were protocols with
only a test's version, so none of it could run in the real app.

## Approach

| part        | what it is now                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| `Outbox`    | `DialedClient`: `POST /v1/runs/health` at once, no queue (D-251)                                          |
| `RunSource` | `DialedClient`: `GET /v1/runs/{runId}`. A 404 is "not there"; any other failure is thrown                 |
| `KnownRuns` | `RecentRuns`: the runner's own runs on the feed's first page, waited for 5 seconds at most                |
| `LiveRuns`  | in `App/`: builds `RunEdges`, the `RunWatch` and the `RunOwnership` over HealthKit, the files and the API |

- **The fields sent are listed once.** The body is `HealthRunPayload`'s own
  JSON read into the generated type, which refuses a field the contract lacks.
- **Two refusals have words of their own.** `CONFLICT` and `DAILY_LIMIT` become
  `RunRefusal`. `Problem` now reads `limit`, which the second one carries.
- **Any verdict ends a run's wait**, also a word this build does not know.
- **The known runs come from the feed.** `GET /v1/runs` takes a personal token
  only, and the feed is the session's one list with a start and a duration. It
  has only runs with a kit. A run it misses is asked about once more than
  needed; the server still finds it when it is sent.
- **They are asked for only when Health has a new workout**, so a look that
  finds nothing makes no request.
- **5 seconds**, because a look can come in the background and the new runs are
  kept only after the answer. With no answer, none are known.
- `RunSource` and `ServerRun` move to `DialedPlatform`, beside `Outbox`, so the
  client needs no new dependency.
- The HealthKit adapters can be made without naming HealthKit, which the app
  target may not import.

## Contract touches

- Schema, routes, bindings, queues, crons, `/v1`: **none**.
- `project.yml`, entitlements, `Info.plist`, new packages: **none**.

## Test plan

- `RunsTests` (package): the whole body, what is left out, each refusal, no
  signal, a run not there, whose runs are known.
- `RecentRunsTests` (package): the answer, no signal, an answer too late.
- `RunIntakeTests`: the known runs are asked for only when there is a new one.
- `LiveRuns` is only built here. Its hosted test comes with part B, which puts it
  in `CompositionRoot`.

## Issues

- Advances #1972. Closes none.

## Open questions

- None. Starting the watch, the tapped notification and telling the store who is
  signed in are part B.
