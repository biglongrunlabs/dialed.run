# Design: 429 the iOS feed, read-only

> Wave 34, #1975 (FEAT-07a), stacked on 415's slice (#1966). Plan:
> `docs/ios/workplan/08-screens.md`. Words: `docs/design-deltas/round-72.md` and
> `round-73.md`, items 8, 9, 10g, 15, 19, 20 and 23.

## Problem

A friend who opens the app can see their closet and nobody else's runs. This
lane brings the website's feed to the app to read: who you follow, one entry,
and what people wore in your weather.

## Approach

It keeps 415's shape: a `Feed` logic package, a `FeedFeatureUI` package of
views, and one `FeedScreen` that 428's tab table takes. Four steps, each usable.

**1. Following.** `FeedModel` over `FeedSource`, which the API client becomes.

- It opens on Your conditions when the runner follows nobody, else on Following.
  Once they pick a tab, their pick holds.
- States: loading, nobody yet, posts, more posts, the end, a failed first page,
  a failed next page. A failed next page keeps the posts above it.
- Pull to refresh, and a reload on coming back after `FeedTiming.staleMinutes`.
  Pulling down reads the first page, and asks the server for its photos again.
  Coming back, Try again and closing a page of the website, Log a run's too, read
  as many pages as were shown. New runs go in above the one being read, which stays where it is;
  at the top of the feed they are seen. A failure keeps what is shown.
- **Every post is laid out** (`VStack`, not `LazyVStack`). A lazy column guesses
  the heights it has not drawn, and part of the way down 20 posts it never
  settled while something read the whole screen, as an assistive technology does,
  so the app stopped answering. Seen with XCTest reading, not yet tried with
  VoiceOver. Photos are what a long feed costs, and a slot far from view keeps
  none (design 413).
- **`FeedSettlesTests` needs the simulator's reading on.** SwiftUI gives a
  hosted test nothing to read until then. `ios/scripts/test-hosted` turns on
  `ApplicationAccessibilityEnabled` in `com.apple.Accessibility`, and puts it
  back after. Apple does not document that setting. If an iOS drops it, the test
  fails and says nothing was read, as it does when run from Xcode.
- A post held down lifts off the page with the page's ground and a margin behind
  it, so nothing shows through its words.
- A photo that failed is asked for again after each read that works.
- Press and hold on another runner's post offers Report (round 72, 7g). The
  runner's own post has no menu: its one action is at the end of its page.
- When Show more fails, the reason scrolls clear of Log a run.
- **No copy on the phone** (item 15). With no signal it says so, with Try again.
- **A notice waits for its place** (owner, 2026-12-27). It appears when the end of
  the feed it is about comes into view, and VoiceOver says it then, not before. A
  failed refresh is about the top, a failed next page about the bottom. So a
  refresh that fails while someone is down the feed is neither drawn nor said
  until they are back at the top, and never if a later read works first.
- No Useful button. "Find a runner" opens the website.
- The waiting run's line (10g) asks a one-method `WaitingRunSource`. The app
  makes it from 416's `RunStore` when both are on main, so neither lane waits.

**2. An entry.** `EntryModel` reads `GET /v1/kits/{id}`. A post is one button that
opens it. Photos open full screen in the design system's viewer.

- The order is the website's. A band says when a run is hidden for a check.
- The last row opens the website: "Change or delete this entry" on the runner's
  own run, "Report this entry" on another's (step 4's address).
- "Did it work?" opens the website's verdict page until the app's own is on main.
- A run that is gone goes back to the feed, as the website does. A later read
  that fails keeps the run on screen, with Try again.
- A piece with a link shows its shop's site, which opens in the browser sheet.
- `WebsitePage`, `ShopSite`, `Forms(joining:)`, `TextButton` and the group names
  are 32a's (#1971), copied as they are. Whichever lands second drops its copy.

**3. Your conditions.** `ConditionsModel` reads where the runner's profile says
they run, then the weather there. The app never asks for the phone's location.

- `Spot` keeps no more than two decimals of a degree, so nothing finer can be
  sent. A test holds the address that leaves the phone.
- Two tabs sit under the title, underlined in pink and teal as on the website.
- "Set your city" opens "How you run" in the website's settings, and the weather
  is read again when that closes. "Open the Call" goes to the Call tab.
- Following has the website's one line about the runner's saved city. It is left
  out when it comes while the feed is scrolled, and a failure is not said.
- A place's short name, the groups and the weather's words are golden vectors.
  For those, three functions of the website moved from `ConditionsTab.tsx` to
  `consensus/conditions-words.ts`, unchanged.

**4. Report** came with step 2. **Delete photo** is its own PR, after #2146.

**Words and measures are the website's.** The posted line, the temperature
range, the shares and the summary are golden vectors. A verdict or a sky this
build does not know draws nothing; it never fails the page.

## Contract touches

- Schema, routes, bindings, queues, crons, `/v1`: **none**. No third-party package.
- `ios/project.yml` (the owner's): the two new packages. Approved by the owner, 2026-12-23.
- `scripts/ios/golden-vectors.ts` and its test's file list (protected paths).
- Screens: E1, E2 and D, as `following`, `your-conditions`, `entry` and
  `entry-photo-delete` in `ios/parity/screens.json`.

## Test plan

- `swift test` at 100%: `FeedModelTests`, `EntryModelTests`,
  `ConditionsModelTests`, `PostTests`, `PostedLineTests`, and `FeedTests` in
  `DialedAPI` behind the stub server.
- Simulator, against stubs: `FeedScreenTests`, every state above, with the audit,
  the largest text and dark.
- Journey, against the local Worker: `FeedJourneyTests` on the `following-feed`
  scenario, from the feed to an entry. It is new because no journey reaches the
  feed; only a real server proves the page, the photo and the cursor agree. Its
  second test scrolls `photo-feed`, a bright, a dark and a busy photo, past what
  floats over them.

## Issues

- Closes: #1975, with the last step.

## Open questions

- **Guess:** the website's "runs still need a verdict" line is left out. The
  backlog is `ios-v1`, and the plan does not list it for this build.
