# Design: 527 The runner's own post gets a press-and-hold menu (#2351)

## Problem

Press and hold on another runner's post in the feed offers "Report this entry".
On the runner's own post it does nothing. The owner asked for a menu there too
(2026-12-26), with the row its run's own page has: "Change or delete this
entry".

## Approach

| post             | in its menu, and the last row of its run's page | opens, on the website    |
| ---------------- | ----------------------------------------------- | ------------------------ |
| the runner's own | Change or delete this entry                     | the run's page           |
| another runner's | Report this entry                               | that page, on the report |

- `RunAction` in `Feed` says which of the two a run has, its words and its
  page. The post and the run's page both read it, so the menu can only offer
  what the page does (iOS-1 item 7g).
- The item is not marked destructive: it opens a page, and the website asks
  before it deletes.
- VoiceOver has the same item among the post's actions, as it has Report, and
  the row on the run's page needs no press and hold.
- The feed is read again when the website closes, so a changed or deleted run
  shows as it now is. That is as before.

Left out: a menu on a run that is ready to log. A menu repeats what the item's
own screen does, and that screen only logs the run. It stays with #1972.

## Contract touches

- Schema, routes, bindings, API: **none**
- Screens: Feed. No new words.

## Test plan

- Package tests: each kind of run has its words and its page, on the post and on
  the run's page.
- Screen test: `testHoldingAPostOffersWhatItsRunsPageDoes` holds another's post
  and the runner's own, opens each page and closes it again.

## Issues

- Closes: #2351
- Opens: none

## Open questions

None.
