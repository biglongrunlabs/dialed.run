# Design: 524 a run from Apple Health, switched on

> Part B of what is left of #1972 (FEAT-04a), over design 523.

## Problem

Every part behind a run from Apple Health is written, and nothing in the app
starts any of it. A tapped notification has a place to wait (`RouteInbox`) and
no screen that takes it.

## Approach

**The watch** (`CompositionRoot.lookForRuns`). A look at Health is made at
launch, at unlock, when the app comes to the front, right after Health's
question and once the server has named the runner. None is made with nobody
signed in, or where a scenario plays the server.

**Who is signed in** is told to the kept audiences and to the run store, both
of them even when one fails (`RunOwners`).

**A tapped notification** (`HomeVisits`). `NAVIGATION` has it as a cut, with
the tab's root behind its screen. So the tabs start again, with Log a run open
at the run, and whatever lay over them is gone. What lies over them is put away
first (`Covers.putAway`): a view taken away under a page of the website leaves
that page there, empty. Log a run opens once the new tabs are on screen.

- A form with something to lose asks first (iOS-1 item 7i), in the words its
  own Close uses (`CloseQuestion`): a kit or verdict that may have been saved
  asks "This may already be saved. Close anyway?". The form in front draws the
  question, because only what is in front can show one: `holdsDraft` does it,
  as it does for Log in again. Giving up stops what the form's own Discard
  stops.
- A place waits while nobody is signed in, or while something has to be
  finished over a form.
- The visits belong to one stay in the tabs, and a place that waits is dropped
  when the runner signs out. So nothing opens by itself at the next sign-in.
- A run that is no longer waiting opens nothing: Log a run closes again, and
  the feed is there.
- A runner who keeps editing stays. The run is still in the list.
- iOS's link to the notification settings opens You, which leads to the
  website's.

**The feed's line.** The feed reads which run is waiting when it appears, and a
look may end after that. `RunIntake` says when a look has ended, also one that
an alert from Health began, and the feed reads its line again. It never waits
for a look.

## Contract touches

- Schema, routes, bindings, queues, crons, `/v1`: **none**.
- `project.yml`, entitlements, `Info.plist`, new packages: **none**.

## Test plan

- Packages: `RunOwnersTests`, `HomeVisitsTests`, `DraftsTests` (leaving for
  another screen), `RunIntakeTests` (a look that ended is told), `FeedModelTests`.
- Hosted: the live app has every part, a scenario's has none.
- `HealthJourneyTests`: Health is set up, a run is synced with no route, effort
  or word on indoors, its notification is tapped, and it is logged to Noted.
  Then the runner signs out and in again, and nothing opens by itself.
- The workout a test saves is asked for together with what the app reads. Asked
  for alone, iOS 26.5's simulator forgot that the reading was asked for.
- On a phone: `docs/ios/health-device-checklist.md`.

## Issues

- Closes #1972, once the checks on a phone are done or have an issue.

## Open questions

- None.
