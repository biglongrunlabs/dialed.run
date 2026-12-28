# Design: 475 weather attempts and the hourly retry say what happened (#1889)

## Problem

A run whose weather did not arrive left no usable trace. The attach logged the
provider's words with the run's id, and the hourly retry logged only the runs it
gave up on. "The cron ran" and "the cron recovered a run" read the same.

## Approach

**One line per failed attempt**, from the save, the import and the cron alike:
`{ code, elapsedMs, error }`. No run, place, URL or message.

- The adapter names its own failures: `timeout`, `network`, `http-<status>`,
  `too-large`, `invalid-json`, `invalid-shape`, `no-key`. The deadline covers
  the body too, so a body that stalls is a `timeout` and not a bare rejection.
- Around it: `budget-spent`, `storage` (our own databases) and `unexpected` (an
  error the adapter did not name). `error` is the error's name.
- `elapsedMs` is the failed step's alone, so a 10-second deadline reads as one.

**One line per firing**, `[weather] retry cron: pass done`, zeros included:

| field                            | reads as                                                         |
| -------------------------------- | ---------------------------------------------------------------- |
| `selected`, `limit`              | runs taken; at the limit, more may be waiting                    |
| `attempted`                      | less those gone, settled since, or with no place                 |
| `attached`                       | recovered                                                        |
| `failures`                       | attempts left pending, counted by code                           |
| `budgetDenied`                   | held by their runner's day's budget                              |
| `awaitingHours`                  | an hour has not settled yet; nothing failed                      |
| `errored`                        | the attach threw; each is its own Sentry event                   |
| `stillPending`                   | of those selected, left waiting by this pass                     |
| `markedFailed`, `failedOnOneTry` | given up on; of those, how many had one try and not the window's |

It replaces the line that listed the given-up runs' ids: the Desk's Gave up
lists them.

## A run logged by hand long after it was run

Confirmed, and now pinned by a test. With no import, the window opens when the
run's last hour settles, not at the save. A run saved more than five hours after
that is failed by the first hourly pass that cannot attach it: the save's own
try, then one more. `failedOnOneTry` counts it.

A full window needs no schema change: the save's time is in the run's ULID, and
in its `idempotency_keys` row. The cost is that the runner can set conditions by
hand only once a run is `failed`, so they would wait up to five hours for that
instead of one. Recommended, but it changes what a runner sees, so it is the
owner's call and is not in this change.

## Contract touches

None: no schema, route, binding or screen.

## Not done

The deadline stays at 10 seconds. The issue asks for a live request to be
measured before it is raised, which needs the provider's key and network.

## Test plan (all vitest, `worker`)

- `provider.test.ts`: the code each failure carries, headers and body.
- `sample-failure.test.ts`: the fallbacks, and that no message gets through.
- `attach.test.ts`: the whole line for a failure, its time, storage failures.
- `retry.test.ts`: the whole summary for nothing waiting, every outcome in one
  pass, a throw and two races, and a late save beside a full window.

## Issues

Closes #1889.
