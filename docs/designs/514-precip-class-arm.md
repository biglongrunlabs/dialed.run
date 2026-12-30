# Design: 514 a rain class reaches a page only through its word

## Problem

The app stores how wet a run was as a class: "dry", "damp" or "wet". A
screen says the class in the sky words, where "wet" reads "rain"
(`PRECIP_WORD`, `src/lib/contracts/temperature.ts`). Ten screens printed the
class itself, so one run read "wet" on one screen and "rain" on another
(#1610). They are fixed, and nothing stops the next one (#1853).

## Approach

A sixth arm, F, of `dialed/measures-door` (design 339), the same shape as D,
its unit-key arm. An expression whose every value is a rain class (a name, a
field, a call or an entry, possibly missing) is reported when it reaches:

- a template, a JSX child, `String()` or `+ "text"`, by D's own walk;
- the word of a `measuredLine` part: `{ kind: "word", word: … }`, or the
  shorthand `{ kind: "word", word }`.

Each is climbed to through a fallback, a branch or a change of case.
`PRECIP_WORD[…]` is a string, so it passes. The rule's own opt-out covers a
board that draws the class on purpose; none does today.

The rule and `in-list-bounded` now take their opt-out from `optOutRule`
(`eslint/opt-out.ts`), as `run-zone` does. Each had its own copy of that
code, and the duplication gate asks a changed file's copies to go.

**Hits on main at `35e75e53f`: 0.** #1610 fixed every site the issue's
prototype found. To show the arm still sees them, all 16 uses of
`PRECIP_WORD[…]` under `src/` (13 files) were put back to the raw class: it
reported 16, one for each, and nothing else.

Not covered: a class widened to `string` before it is printed, and a class
in an attribute (`aria-label={precip}`) or a prop, where D does not look
either. The issue says the arm could also hold the other closed sets that
have a word table (`Effort`, `ManualSky`); it is not built, because no such
bug has been filed.

## Contract touches

Schema changes, route files, bindings, queues, crons, screens: **none**. No
change to `eslint.config.js`: the rule is already on.

## Test plan

`test/eslint/measures-door.node.test.ts` (vitest, `node`): a report for each
place text is built and each way a class is read; no report for the class's
word, a class compared, stored or used as a key, another set that shares some
of its values, and a site with an opt-out. A pin holds the rule's classes to
`PRECIP_LEVELS`.

## Issues

- Closes: #1853.
- Opens: none.

## Open questions

None.
