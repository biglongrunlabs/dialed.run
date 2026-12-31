# Design: 432 the kit and the verdict, on the iPhone

> #1974 (FEAT-06a), stacked on the proof slice (design 415). Online only.
> Plan: `docs/ios/workplan/08-screens.md`, FEAT-06a.

## Problem

A run is worth nothing to a runner until they say what they wore and whether it
worked. This is that loop in the app: from a run, to its kit, to a verdict, to
Noted.

## Approach

Two packages, `Log` (logic) and `LogFeatureUI` (views), over calls
`DialedAPI` gains.

| step         | model           | what it does                                                         |
| ------------ | --------------- | -------------------------------------------------------------------- |
| the flow     | `LogFlowModel`  | opens a run at the right step, moves on, closes                      |
| How far      | `DistanceModel` | only for a run with no distance: asks, then sends the run (item 27)  |
| the kit (A2) | `KitModel`      | the suggestion, the closet by conditions, "at least one", the attach |
| verdict (A3) | `VerdictModel`  | the five cells, chips, effort, who sees it, Log it, then Noted       |

- **The run is handed in.** `Log` declares `RunBeingLogged`: open it, send it
  with a distance, note its kit, note its verdict. #1972's `RunStore` becomes it
  in one small type; until then the debug build's `PretendRun` is. So this does
  not wait for Health, and `Log` never sees a workout.
- **Where a run opens** is a rule in one place: no distance, then no kit, then
  no verdict. A run whose kit was attached on the web opens at the verdict,
  because `kit-options` answers its `kitId`.
- **Closing never loses the run.** It stays ready to log until it has a verdict,
  and opens at the step it had reached (owner, 2026-12-22).
- **One entry, however many tries.** The same kit sent again goes under the same
  key. Picks or an audience changed since are another thing to save (#2269), so
  they never go under that key: `KitSender` changes the kit the run has by then,
  from the revision it reads, and a run with none gets it under a new key. The
  server answers a run that has a kit with that one, so what comes back is
  compared after every attach. A kit chosen elsewhere stays, and is only narrowed,
  to an audience the runner picked here. A verdict carries the revision the
  screen read, so a repeat is answered as saved and a stale one is refused.
  The app then says "This changed since you loaded it.", and a second Log it
  saves over the newer one. Where fewer can see the kit by then, the screen shows
  that audience first.
- **A lost answer is not a refusal.** A send that got no answer the app could use
  may have saved, so the screen says that, and Close asks about that. A narrower
  audience picked after it is kept on the phone (`OwedAudiences`) and sent
  when the flow closes, when the app comes back and before the run opens
  again. It only narrows, and only a kit that has an audience sent from here. It
  is dropped once an earlier try can no longer land. Until then the run opens
  on it. A session that ends keeps it for the same runner, and a sign-out sends
  it first, for three seconds at most.
- **The audience is read once**, when Next or Log it is pressed.
- **A session that ends on the way** is logged in to again over the form, and the
  same thing is sent: the distance, the kit and the verdict each go through
  `Drafts.sending`.
- **The verdict opens at once.** Its record, the counts and who may see it are read
  after, and the record is dropped once an answer is given, so no cell moves.
- **Only the suggestion waits.** The picker and Next are there at once. While
  the weather is on its way the app asks again every 10 seconds, for 3 minutes,
  as the website does. A failed suggestion is no suggestion.
- **Coming back to a step keeps it.** The root view appears again after every
  pushed page, and opens the run only while no step is there.
- **What is being sent cannot be changed**, so Noted shows what was saved.
- **A piece that left the closet leaves the picks.** After a conflict the closet
  is read again, so Try again sends only what is still in it.
- **Who sees the run is chosen on the kit screen too** (owner, 2026-12-24). The
  verdict's "Who sees this run" is also at the top of the kit screen, in the same
  words, above the suggestion because "That's it" sends the kit. It starts at the
  runner's default, which `kit-options` answers, and goes with the attach. The
  verdict opens on what was picked and can still change it. The website keeps the
  choice on its verdict screen.
- **A refusal keeps every answer.** Picks, tags, flags, effort and audience stay
  in the model, and Next or Log it is the retry.
- **After the save, nothing can fail it.** Noted's count is read afterwards. With
  no count, Noted stands alone.

**The website's rules are ported, not restated**: the five chips
(`entries/chips.ts`), what the filter shows (`KitPicker.tsx`), Noted's sentence
(`noted.ts`) and the band line (`BandHistory.tsx`). The chips and the band's
arithmetic get golden vectors, so a change on the website fails here.

**Look.** The black band is page content and scrolls; Back and Close float on it
(items 5 and 6). A category's list, the suggestion's pieces and "Anything
specific?" are pushed, with a system title (item 17). Haptics are item 7d's.

**Order**: the API calls and words; `Log`'s rules and models; the views, screen
tests and wiring; the journey. Photos on the kit are a change of their own, after
#2146.

## Contract touches

- Schema, routes, bindings, queues, crons: **none**.
- `/v1`: `visibility` answered by `kit-options`, and optional on the attach and on
  #2269's change of pieces. A lane of its own builds that part.
- `ios/project.yml`: `Log` and `LogFeatureUI`, the owner's to allow.
- Screens: A2, A2b, A3, A3b and Noted.

## Test plan

- macOS, at 100%: each rule and each model, `DialedAPI` behind a stub.
- Simulator: every state of each screen, with the accessibility audit.
- One journey on the local Worker, the retry after a dropped connection in it.

## Issues

- Part of #1974. Opens: #2229, small muted text on the hatching.
- #2264, two small faults a review found.
- Closes #2269, whose API half comes first.

## Open questions

None. The owner chose the words for a lost answer on 2026-12-25, knowing the one
exception to "If it did save, we'll change it to Private when you're back
online.": a runner who signs out before the change gets through leaves the run as
it was saved, and is not told. They answered these three on 2026-12-24, each as
built:

- **Closing with pieces or answers chosen** asks first, and the question names
  what would be lost. Back drops the picks without asking.
- **"Confirm your email" and "Change"** (the anonymous totals), under "Only you",
  open the website, with the arrow, as "Add a piece" does.
- **"Not now, leave it in the queue."** stays, and closes the flow.
