# Design: 431 the iOS closet, a piece and adding one by link

## Problem

The app shows the closet's list and nothing behind it. A friend needs to open a
piece, add one by pasting its link, and find a piece among many (FEAT-03a,
#1971). The words and their order are the website's; rounds 72 and 73 say what
differs.

## Approach

Four parts, in this order, each one usable without the next.

**1. A piece** (`piece-detail`, `PieceModel`, `PieceView`), pushed from its tile.
"Piece" in the bar, then the website's order: kind and tags, name, shop page and
what its read found, colour, photo, record, range, what it is made of.

- Edit, Retire and Delete are rows that open the website, and so does "Wrong?".
  A retired piece has Unretire in place of Edit and Retire. The piece is read
  again when the page closes. One deleted there takes the screen back.
- No "Pairs with" (round 73, item 3). The website has no list of runs here, so
  the wear history is the record line, as there.
- "Shop page" opens the stored link itself, not the website's `/out`: the
  system's browser may not be signed in there.
- States: loading, over what the list already knows; the piece; no connection;
  our end failed; gone.

**2. Add by link** (`add-by-link`, `AddByLinkModel`, `AddByLinkView`), full
screen with Close. Paste, then the form, filled as the read answers.

- `LinkFill` is the website's rule (`link-fill.ts`): a read fills only what is
  empty and not changed by the runner, and a category goes before its type. The
  app asks every two seconds, for the website's two minutes.
- A page that can't be read opens the same form, empty, with the link kept and
  round 73's words. Out of reads, it says when they are back.
- **Nothing is checked in the app**, in place of the plan's generated rules. The
  server refuses a field by a code, and the app has the website's sentence for
  each, as sign-in does. So there is no validator to drift.
- The keyboard corrects nothing in Brand, Name, Size and Colorway: a maker's
  words are not typing mistakes. A correction that came after a refusal would
  also count as the runner's change and take the field's message away. That has
  not been seen to happen.
- Which types and attributes a category has, the range a piece is estimated to
  work at, and a name's gender are the website's rules, held by golden vectors.
- One idempotency key for each add, kept across Try again.
- "Already in your closet" is under the form, from the closet's own copy.
- Close and a swipe down ask first once something is typed.
- A session that ends here, or terms that changed, lies over the form, which
  stays (design 428, part 3). The link, each ask after the page and the piece
  are sent through `Drafts.sending`, so they go again after Log in.

**3. The closet's list**: Sort and Filter, retired pieces, a tile that opens its
piece, and a menu on press and hold with that piece's own actions. The filters
are worked out on the phone from the copy, so they work with no connection.

- The rules are the website's, held by golden vectors: which pieces overlap a
  range, how well a piece is known, and the most dialed order. A filter's counts
  are of the closet, not of what the other filters leave.
- The website's Type filter, under a chosen group, is left out: round 73 lists
  what the sheet has, and it is not there.
- "Most dialed" and "Retire?" are worked out here too, over the pieces in view, by
  the website's rule and held by the same vectors.
- Works at is one bar with two thumbs (`RangeBar`). An end put back at the
  closet's own is open. The thumbs never cover each other, and each is
  adjustable with VoiceOver. Where no piece has a range it says Untested, as on
  the website.
- Press and hold offers the rows of the piece's own page. They open the website,
  so its confirm sheet is the one that asks.

**4. The photo**, in its own PR, after #2146 and #1992.

## Contract touches

- Schema, routes, bindings, queues, crons, `/v1`: **none**. It calls
  `GET /v1/closet/pieces/{id}`, `POST /v1/closet/pieces`, `POST /v1/link-reads`
  and `GET /v1/link-reads/{id}`. No third-party package.

## Test plan

- macOS, at 100%: `PieceModelTests`, `AddByLinkModelTests`, `LinkFillTests`,
  `ClosetFilterTests`, and golden vectors for the rules above.
- `DialedAPI`, behind a stub: each call, and each of the read's eight outcomes.
- Simulator, against stubs: each state above, with the accessibility audit, at
  the largest text, dark, and with Reduce Motion.
- One journey, against the local Worker, since it crosses three screens and a
  queue: add a piece by link, see it in the grid, open it.

## Issues

- Closes: #1971, with part 4. The exact shade is #2004's, with the full form.

## Open questions

- None. New wording goes to the owner before it is built.
