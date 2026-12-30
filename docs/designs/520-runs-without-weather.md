# Design: 520 the runs list and a run's page load when the weather can't (`runs-without-weather`)

> The last pages of #1582's conditions row. Behaviour and wording: the owner,
> 2026-12-28.

## Problem

A run's weather is in a second database. When it couldn't be read, the runs list
and a run's page showed the whole-page "Didn't load", though the runs had loaded.
Other pages leave the weather out (design 497). Here "none" has words of its own:
"No weather came back for this time and place." They would be untrue of a run
whose reading is saved.

## Approach

`RunSummary` carries `isWeatherUnread`. While it is set, `canSetConditions` is
false, on every run.

| where        | shows                                                          |
| ------------ | -------------------------------------------------------------- |
| a run's page | "Conditions didn't load", then "Reload the page to try again." |
| a list row   | the date and distance; no conditions, no badge, no button      |

A run still waiting for its weather, and an indoor run, read as before: the run's
own row says so. Start times fall back to the runner's zone. The error goes to
Sentry as `runs-list-conditions` or `run-page-conditions`.

**Who still fails.** The page and `/v1` share `getRunSummary`. `/v1` hands in a
report that throws, so it answers as it did: an app must not be sent a run as if
it had no weather.

**The upload's own card (#2519).** The card is drawn from `getImportOutcome`,
which failed with the weather: the screen stayed on "Reading", then said
"Nothing saved" of a saved run. Now the outcome carries the run marked
`isWeatherUnread`, and the error goes to Sentry as `upload-card-conditions`.

| where                         | shows (wording: the owner, 2026-12-30)                                          |
| ----------------------------- | ------------------------------------------------------------------------------- |
| the card's conditions         | "Conditions didn't load", then "Your run is saved. You can go on without them." |
| the status region             | "Loaded morning.gpx. Conditions didn't load."                                   |
| the start-time correction     | "Was at 6:04 AM", with no word for the weather                                  |
| a file that is already logged | as before: no conditions, and "Already logged."                                 |

The card keeps asking within the two minutes it already had, so weather that can
be read again appears by itself, said as "Weather found." It sits in the slot the
fetching state uses, so nothing under it moves when that happens. Each
ask says whether the last one already met unread weather, so one upload is one
report, not one every two seconds.

`runs` keeps its own catch rather than `conditionsOrNone`: that one answers "none"
for a failed read, and `runs` may not import `feed`.

**"What did you wear?" (#2498).** The page takes the run summary, so it loads
too. Its suggestion line and the status region say "Conditions didn't load, so
no suggestion." while `isWeatherUnread` is set and the page has no conditions of
its own (wording: the owner, 2026-12-29). The page reads the conditions apart
from the summary, so when that read worked, they are used. A run with no weather
keeps "No weather on this run, so no suggestion."

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: R (run detail) and the runs list, one new state each.

## Test plan

- worker, `test/runs/weather-unread.test.ts`: both pages with every weather
  statement throwing, and the cut month's count.
- worker, `test/api/run.test.ts`: `/v1` still fails.
- ui: the page's new row, with and without a place, and the list's row.
- ui, `attach-kit.dom.test.tsx`: the line and the status region, for a run whose
  weather wasn't read, one that has none, and one whose own read worked.
- worker, `test/runs/imports.test.ts` and the polling policy's test; ui,
  `upload-form.dom.test.tsx`: the card, the region, the "Was" line, the receipt,
  and the weather arriving late.

## Issues

- Closes: #1582, with design 499, #2498 and #2519.
