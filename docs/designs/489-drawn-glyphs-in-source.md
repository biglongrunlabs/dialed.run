# Design: 489 A drawn glyph is never heard, on any screen

## Problem

`transcripts-heard` fails a transcript that says a "·", "›", "▾" or "✓", but
it hears only the screens a browser test ends on. The same defect on any other
screen was found by hand (#1639, #1750). And nothing checked #1123's rule, that
a sentence the status region says is not heard again (#1856).

## Approach

- **A source scan**, `test/architecture/drawn-glyphs.node.test.ts` (#1843). A
  glyph in JSX text, in a string child, in an `aria-label`, `hint`, `label`,
  `legend` or `title`, or in `useFormSubmit`'s `labels`, must sit under
  `aria-hidden` or beside a `said`. A string is followed through a ternary, a
  template, a `join` and a `const` of its own file. The issue left the last out;
  following it found three more real sites and no false one.
- **A fifth transcript rule** (#1856). A line of four words or more that a status
  region also says fails. A number is not a word there: "# to # degrees" is a
  measure two places may share.
- **One list of glyphs**, `test/architecture/drawn-glyphs.ts`, read by both.
- **The sites** use what the code has: `Dotted`, `Dot`, `Spoken` and
  `PathWords`. Nothing drawn changes. "Sent ✓" is said "Sent.", as Resend's
  status region already says it.

The scan does not follow a function call, so a helper that returns a dotted
line is still found by hand. `codeCounts` and `madeLine`, which #1843 names, now
return their facts for `Dotted`. #1750 keeps the rest.

## Contract touches

- Schema, routes, bindings: **none**. Screens: no drawn change.

## Test plan

- vitest `node`: the scan and the fifth rule, each on samples and on the tree.
- vitest `ui`: each changed site's existing test reads what it draws and what it
  says.
- No new e2e spec. Three journeys find a control by its new spoken name.

## Issues

- Closes: #1843 (with #1856, closed in its favour). Opens: none.

## Open questions

None.
