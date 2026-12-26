# Design: 430 the Call on iOS

> Wave 34, lane 33-ios. #1976 (FEAT-09a), stacked on 415's slice (#1966). Plan:
> `docs/ios/workplan/08-screens.md`. Words: `docs/design-deltas/round-73.md`,
> items 7, 15 and 18.

## Problem

A friend with the app cannot ask what to wear. The website's Call answers that,
and `GET /v1/call` already carries its sentences. This lane draws the answer.

## Approach

415's shape: a `Call` logic package over a one-method `CallSource`, a
`CallFeatureUI` package of views, and one `CallScreen` for 428's tab table. It
takes a model and how many of the website's pages were put away.

**The server words the Call; the app draws it.** Each sentence comes from the
API. What the website words in the browser (the hour, the effort line, the count
of runners, "2 more") is in `DialedDomain`, held to the website's functions by
golden vectors, so a change there fails here.

Three steps, each usable:

1. **Before 15 verdicts**: the count and the coverage. Log a run is the shell's
   button, over the tab bar on every tab; the page has none of its own (owner,
   2026-12-25).
2. **The Call**: confident, borrowed, and no forecast, with the kit, the
   paragraph, the runners, why-nots and coverage, in the website's order.
3. **When**: the day, then Usual, Now or Other time, then "Show this hour".
   Other time is the system's time picker on quarter hours from 4:00 AM to
   10:00 PM, the website's range. The effort asks at once.

| state                      | drawn                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| nothing read yet           | skeletons where the Call will be                                               |
| the first read failed      | why, and Try again (item 15)                                                   |
| a later ask failed         | why and Try again, over the Call it had; the pick goes back                    |
| another Call is on its way | after 300 ms, brackets breathe round the hour and effort over the verb (#2294) |
| a gate in the way          | the root asks what is unfinished, as the closet does                           |

- **The newest ask wins.** Picking twice drops the first answer when it lands late,
  and so does asking the same thing twice: each send has a number.
- **A page put away asks again.** The app counts the website's pages closed on any
  tab, so a run logged or a verdict given there moves the count at once.
- **A picked day ends at midnight.** Asked again on a later day, "Tomorrow" is left
  out, and the server takes the next time that hour comes. The API does not send
  the runner's zone, so midnight is the phone's.
- **A new Call is heard.** Once a pick's Call is on screen, VoiceOver says its hour,
  its effort and its verb. One the app read again by itself is not said.
- **The hour line's brackets hang** in the margins, so the line starts where the verb
  does.
- **No copy on the phone** (item 15): a Call is for an hour that passes. Coming
  back after `FeedTiming.staleMinutes` reads it again. There is no pull to refresh:
  that is the feed's alone (iOS-1 item 7e).
- **The credit** is a link with an underline and no arrow; VoiceOver says it opens
  the web (iOS-1 item 10e).
- **Now stays on Tomorrow**, muted, as design 365 ruled for the website. The row is
  disabled, which VoiceOver still stops at and calls dimmed.
- **One heading**: the verb, or the count. "The Call" is a plain title, as on the
  website, so the screen passes no title to the frame.
- **Brackets** are the engine's slots and are not drawn (Round 62, 364.1).
- **Why-nots** are buttons that say if they are open. "2 more" goes once pressed,
  and focus moves to the first row it showed.

- **The hour's sheet** closes by a flag of its own, and the hour stays: the sheet
  still draws it on its way out, and an emptied binding stops the app.
- **Its tab** is a row of `DialedApp`'s table, in place of the website's stand-in
  (design 428).

## Contract touches

- Schema, routes, bindings, queues, crons: **none**. No third-party package.
- `/v1/call`'s count gains `threshold` (#2223; owner, 2026-12-23), so 15 is never
  typed in Swift.
- `ios/project.yml`: the two new packages and nothing else (owner, 2026-12-23).
- `scripts/ios/golden-vectors.ts` (protected): `call.json`.
- Shared with the feed (429): the two failure sentences and the weather credit.

## Test plan

- `swift test` at 100%: `CallModelTests`, `HourPickTests`, `CallWordsTests`
  (golden), and `CallTests` in `DialedAPI` behind the stub server.
- Simulator, against stubs: `CallScreenTests`, each state above, with the audit,
  the largest text and dark.
- Journey, against the local Worker: `CallJourneyTests` on `call-learning` and
  `call-ready`. New, because no journey reaches the Call, and "Done when" is the
  website's words for the same account.

## Issues

- Closes: #1976, with the last step.

## Open questions

- **Guess:** a failed read says "Our end failed." alone. The website adds "Your
  feed is fine." only on the Feed and the Closet.
- **Guess:** a why-not says "Expanded" or "Collapsed" after its question, the
  words iOS uses. SwiftUI has no state for it outside its own disclosure group.
- **Differs from the website:** Other time always holds a time, because the
  system's picker cannot be empty. Before 4:00 AM it starts on 4:00 AM.
