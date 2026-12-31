# Design: 385 the /v1 compatibility check and the validation corpus

> Lane 33c, wave 33. #1908 (API-07d). Plan: `docs/ios/workplan/02-api.md`
> §API-07d. Decisions D-252 (S-26) and D-255 (S-05).

## Problem

An installed app keeps the contract it was built with, and a deploy changes
the API under it. Nothing yet refuses a change such an app would fail on. And
the app will check what a runner types in Swift, with nothing to hold those
rules to zod's.

## Approach

**`npm run api:compat`** (`scripts/api-compat.sh`) compares `openapi/v1.json`
with an earlier one through oasdiff and fails on a break. I ran 36 kinds of
change through oasdiff 1.43.0. An enum that gains a value is not reported,
because ours are open (the plan's step 2). Its default levels are wrong for us
in four places, which `scripts/api-compat/levels.txt` corrects:

- **A new kind in an open `oneOf`** is an error by default, and oasdiff does not
  see the `{}` beside it. It goes to info: the drift test already refuses a
  `oneOf` that is not open. Without this, the next link outcome (#2133,
  #2135) would fail the check.
- **A removed query parameter** is a warning by default. It goes to error,
  since our rows answer 400 to a parameter they do not declare.
- **A kind or an enum value that is gone or renamed in an answer** is info by
  default. It goes to error: an installed app reads the new one without
  failing, and can show nothing for it.
- **A changed pattern on what the app sends** is a warning by default, because
  oasdiff cannot tell a pattern that takes less from one that takes more. It
  goes to error, so each is looked at. A looser one is an accepted line.

**A body's union members are components**, as an answer's are
(`AddClosetPieceBodyGarmentTop`), but closed. oasdiff pairs components by name.
Members written in place it cannot pair once a change reaches all eight garment
categories, so it reported eight removed and eight added: a safe change failed,
and the line that accepted it would have let a real break through.

The script first proves itself on changes whose answers are known, at least one
for each line of `levels.txt`, so an oasdiff release or a level that stopped
telling them apart fails the job. A
break made on purpose is one line in `openapi/accepted-breaks.md`.

Not caught, and harmless to an installed app: a renamed `operationId`, an
optional member removed, a new problem code on a status it already answers.

Not caught, and not harmless: a rule zod holds in a refinement, such as
`productUrl`'s link check. It is not in `v1.json`, so no level can see it. The
corpus shows it, in the diff of its verdicts.

**The corpus** is `openapi/validation-corpus.json`: inputs written by hand in
`test/api/validation-corpus/`, each with the verdict of the operation's
own schema (no issues, or each issue's path and code). `npm run openapi`
writes it beside the contract. A test fails while an operation the app calls
takes a member with no refused input, members inside a garment or a list among
them. The token's rows are left out: the app
never calls them. PLAT-13 replays it. zod counts a length in code points, and
Swift's `String.count` does not, so the corpus has a password of flags at the
limit and one past it.

## The job (granted by the owner, 2026-12-22)

A second job in `api-contract.yml`, which already runs on these paths. It adds
no action, so `actions.lock` stays as it is. The binary is pinned by checksum,
as actionlint's is, at a release eleven days old.

It compares the checkout with its first parent, which is `main` as it was: of the
merge GitHub tests for a pull request, and of the merge `main` is at.

**It fails from the start** (owner, 2026-12-22), before the App Store release
too: TestFlight builds lag a deploy, and a warning on a green job goes unread. A
break that is meant is one line in `openapi/accepted-breaks.md`.

**A red job does not stop a merge by itself.** `main`'s ruleset requires nine
checks and this is not one. It cannot be added as it is: the workflow runs only on
these paths, so a pull request that touches none of them would wait for it forever.

## Contract touches

Schema, routes, bindings, screens: **none**. No answer or input of `/v1`
changes. `v1.json` names the eight garment bodies as components, so the Swift
client is generated again; `api:compat` finds no break in it.

## Test plan

- `test/api/validation-corpus.test.ts` (vitest, worker): the committed file is
  the schemas' verdicts; every member the app sends, at any depth, has a
  refused input; no
  input for a part its row does not read; names are unique.
- `scripts/api-compat.sh` is tested by its own probes on every run. By hand: a
  removed response member fails, the pending `/v1` branches pass, and a bad
  ref or a missing oasdiff fails.

## Issues

- Closes #1908.

## Open questions

- **Later:** the `api-floor/<appVersion>` tags do not exist until a build ships
  and `minimumAppVersion` is served. The script already takes any number of
  refs, so the job then lists the tags still supported.
- **A photo's form is not in the corpus.** Its body is a file, which JSON cannot
  hold (#2146). Its limits are in the contract itself, on the form's `photo` part.
