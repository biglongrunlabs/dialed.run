## Answered in round 74 (imported 2027-01-01)

Board: `design/Round 74 Rulings.dc.html`. Five rulings, 438 to 442.

**The run's page (D)**

- **438 · The city a run's weather came from: CHANGED, drawn.** "Weather for
  Chicago, IL · Change", under the conditions and above the credit. Only the
  runner sees the city, because a public run promises never to say where you
  ran.
  - Change opens a sheet, "Weather for this run": City, Find, and Round 70's
    result rows with "Use this". It says the city is for this run only. Once
    changed, it also offers the runner's own city. The app gets the same one.
  - The new city shows with "[ Getting it ]" and the old reading under WAS. If
    it doesn't come: STILL CHICAGO, IL, and city and conditions both go back.
    With no old reading, the new city stays and 405's waiting line applies.
  - A verdict stays as given, and counts at the new temperature in the closet,
    the coverage and the Call. The sheet says so first. No "edited" mark on a
    shared run.
  - "Pick a city for this run ›" replaces "Set conditions ›" in 354's row, so
    the reading there is fetched, not typed. "Add where you run" stays. "Set
    conditions" stays where a place is known but no weather exists for that
    hour; such a run has no city line.
- **441 · Adding a photo to a saved run: CONFIRMED, drawn.**
  - With photos: a quiet "Add photo" pill directly under them, with A2's count
    beside it. With none: the same pill in the same place, first under the bar,
    with "Flat on the floor works best." At four, pill and count go.
  - W3 says who will see it, above "Use this photo". Shared: "This run is
    shared. Runners see the photo once it's checked." Public: "This run is
    public. Anyone with the link sees the photo once it's checked." Private: no
    line.
  - Sending: the photo shows in place, last; the pill reads "[ Sending ]"; no
    delete, count unchanged. On: delete appears, the count goes up, and
    [CHECKING] shows to the runner only until screening answers. One photo at a
    time. Leaving the page before it's sent adds nothing.
  - PHOTO NOT ADDED, "The photo didn't upload. Your run is as it was.", with
    "Try again" (same photo, no second blur check) or "Remove it". A refusal a
    retry can't fix shows its reason and no Try again; a bad file gets "Pick
    another".
  - App: the iPhone's menu comes out of the pill, and the delete ask comes out
    of its round button. That replaces the bottom sheet in iOS Round 2
    Details, 6.
- **442 · A day from another year: CONFIRMED,** the rule and all three places.
  "Sat Aug 29, 2026"; without a weekday, "Sep 12, 2025". "This year" is the
  calendar year on the runner's clock, not the last twelve months. Also on the
  public run page. Not in the runs list, where month headings carry the year.
  Supersedes Round 28 #13's "RETIRED MAR 2026": one form for a day everywhere.

**The closet form**

- **440 · Sizes to tap: CONFIRMED, drawn.** Chips under the field, no "Other".
  The field holds the value; a chip fills it, a second press empties it, and
  typing marks the chip it matches ("large" marks L).
  - Order: this runner's own sizes in that category, most worn first, up to
    four, retired pieces included; then XS S M L XL XXL, each size once.
    Changing category changes the chips and keeps what's in the field.
  - Shoes: used sizes only. Empty closet: the six letters; for shoes, the field
    alone.
  - By link: the same block, never tagged FROM LINK. Chips wait for a category.
    The app is the same.

**The icon pack**

- **439 · Underwear: DRAWN.** A brief: no legs, so it can't be read as shorts
  or half tights at 20 px. Named `underwear`, after tights. Its line for
  `icons.js`, which the round did not add there:

  ```js
  underwear: { group: 'garment', keywords: 'briefs boxer briefs liner underwear bottoms', d: 'M3.5 6h17v5c-4 .5-6.5 3-7 7h-3c-.5-4-3-6.5-7-7zM3.5 9h17' },
  ```

**How 441 was built on the website** (#2614, design 541). These are the
build's notes, not Design's words:

- [CHECKING] shows only while screening has not answered.
- Every refusal of a photo comes back with its reason, on the kit step too. A
  wrong type, a file too large and one that can't be read offer "Pick another".
  The day's limit, photos still being checked and a full kit offer nothing to
  press.
- While the run is hidden for review, W3 says nothing about who will see the
  photo.
- Leaving the page stops an upload still on its way. A photo the server already
  has in full is added.
