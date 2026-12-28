# Design: 480 Drafts stay READING while their read is owed (#2392)

## Problem

In a bulk paste, a draft said "Needs you" and "Couldn't read the page" two
minutes after its link was claimed, though its read was still queued or
waiting for the hourly sweep. The list stopped asking then too, so a draft
that filled later showed it only after a reload. Two reads run at a time
(design 477), so the end of a big paste often lands that late.

## Approach

The read's row says whether an answer is owed: `link_reads.status` is
`pending` until the read is `done`, `failed`, or given up by the sweep after
a day. The list reads that, not a clock, so nothing here follows the
Firecrawl plan or the queue's `max_concurrency`.

- `startingValuesForMany` answers each read's fill with `isOwed`.
  `startingValuesFor`, which F and the API ask, does not carry it.
- `stateOf` makes a draft READING while `isOwed`. That includes a draft
  whose product already fills it: the read may still add more.
- `draftsPollMs` asks every 3 seconds while any read is inside its two
  minutes, every 30 once only late ones are left, and then not at all. A
  read waiting for the sweep costs about 120 asks an hour, not 1,200.

The two-minute deadline is unchanged everywhere else: F, the closet tile,
and what a late read applies to a saved piece (design 318 §5). F opened on a
READING draft past the two minutes gets the read's own state, a miss with no
poll, as today, so nothing fills over what the runner types.

No new words: the tag, the sub-line and the line under the list are 390.4's.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: **none**
- Screens: the bulk paste's drafts list (390.4)

## Test plan

All vitest; no Playwright spec, since no journey step changes.

- `link-reads.test.ts`: a read is owed while `pending`, however late, and
  not once it is done, failed or given up.
- `drafts.test.ts`: a late owed draft is READING, a given-up one is not.
- `drafts-view.test.ts`: the asking slows down, then stops.
- `bulk-paste.dom.test.tsx`: a late fill shows without a reload.

## Issues

- Closes: #2392

## Open questions

F opened on a late READING draft says it couldn't read the page, while the
list says it is being read. The issue leaves F's deadline alone, so this
stays as it was.
