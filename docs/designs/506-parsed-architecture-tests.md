# Design: 506 architecture tests that parse the code (`source-tree`)

> #1663, first step: this plan, and the three tests where matching text is
> most likely to miss something. The owner then said yes to both questions
> below; group 1 follows.

## Problem

Most tests in `test/architecture/` match patterns over source text. When the
code takes a spelling the pattern didn't expect, the test passes and says
nothing. They also run in the Workers runtime by default, which most don't use.

One shared reader makes the misses worse. `codeOnly` blanks strings, and with
them everything inside a template's `${…}`: code is lost in 456 of the 1,140
files in `src/`. A pattern that looks for an import path in what is left can
never match, and `weather-tables` had one.

## Approach

`test/architecture/source-tree.ts` reads `src/` once and parses a file when a
test asks for it, with the parser `scripts/diagrams/syntax.ts` already has. It
answers what a file takes from which module, under any name.

| converted                | what the old test missed, and the new one catches                            | on main |
| ------------------------ | ---------------------------------------------------------------------------- | ------- |
| `weather-tables`         | any import of the weather schema: that half could not fail; a renamed handle | 0       |
| `loaders-do-not-write`   | a loader the route names, one a module exports, a function handed to one     | 0       |
| `run-conditions-writers` | `.set({ verdict })`, a row built elsewhere, a spread, a renamed table        | 0       |

Each was replayed in the real source: with one such violation of each rule in
`src/`, all three old tests passed and all three new ones failed.

**The parser is the TypeScript compiler, not ast-grep.** Both parse all of
`src/` in about 0.7 s. ast-grep's pattern found the split call and the shorthand,
but not a renamed table, and it can't follow a loader into another file, so the
code around it would be the same. It would also be a new dependency.

## The other tests

| group                                         | tests                                                                                                                                                                                                                                                                                                               | plan                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| **Parse: who names or imports what**          | `api-thrown`, `client-bundle`, `d1-access`, `one-link-rule`, `one-owner-rules`, `password-change-is-server-side`, `request-gates`, `runner-purges`, `seed-server-stays-out`, `static-bucket`, `system-account`; in Node already: `fetch-sinks`, `side-effect-imports`, `weather-rows`, `lint-tests-outside-stryker` | **done**, bar `d1-access`            |
| **Parse: what a server function's body does** | `api-parity`, `ops-are-shared`, `post-functions-take-input`, `server-functions-are-glue`, `server-functions-declare-method`, `terms-exempt`, `verification-class`                                                                                                                                                   | **done**                             |
| **Parse: routes and markup**                  | `bell-routes`, `failure-path-is-static`, `forms-use-primitives`, `no-disabled-attribute`, `one-h1-per-route`, `open-source-route`, `routes-stamp-hydration`, `signed-in-routes`, `targets-and-focus`                                                                                                                | **done**                             |
| **Parse: one statement's shape**              | `daily-upkeep`, `email-link-landings`, `hold-moves-one-way`, `server-fn-request-check`                                                                                                                                                                                                                              | **done**                             |
| **Stay: class names**                         | `accent-ink`, `measures`, `opacity-encodes-nothing`, `palette-only`                                                                                                                                                                                                                                                 | the rule is about a word in a string |
| **Stay: words, comments, generated code**     | `annotations-are-not-copy`, `audience-only`, `contact-addresses`, `fallow-ignore-has-reason`, `route-tree-registration`, `server-fn-path-reader`, `sign-up-placement`                                                                                                                                               | the rule is about text               |
| **Stay: not `src/`**                          | the tests of workflows, lockfile, docs, configs and acceptance specs, and every `ios-*`                                                                                                                                                                                                                             | YAML, JSON, Markdown, Swift          |

## Group 1: who names or imports what

Twelve tests, 0 hits on main. `source-tree.ts` gained the shared answers: every
name and text in a file's code (`wordsIn`), the names a thing goes by
(`namesHolding`), and whether code runs at load (`isRunAtLoad`).

| converted                        | what the old test missed, and the new one catches                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `one-link-rule`                  | a query's text, and a table in a template's hole                                                        |
| `password-change-is-server-side` | the client under any other name; the app loads it on demand, so that is how a call would look           |
| `client-bundle`                  | a table exported by default or typed, a table outside `src/db`, any package started at load by a parser |
| `request-gates`                  | the builder held in a variable and called with something else                                           |
| `runner-purges`                  | a purge imported under another name, or named in a template's hole                                      |
| `seed-server-stays-out`          | a path in backticks, `import.meta.glob`                                                                 |
| `static-bucket`                  | `env["STATIC"]`                                                                                         |
| `one-owner-rules`                | a typed constant, a comparison written the other way round, a renamed or aliased table                  |
| `side-effect-imports`            | `import {} from`, and an import that doesn't start its line                                             |
| `weather-rows`                   | the table or its writer under another name, SQL with the table in a hole                                |
| `lint-tests-outside-stryker`     | `eslint["lintText"]`, and a test that lints through a helper                                            |
| `fetch-sinks`                    | `globalThis?.fetch`, and a receipt that is not a plain variable                                         |

**What every converted test holds to**, here and in the later groups: an empty
scan fails (tried: all twelve fail), and each form the old text rule caught is
still caught, kept as a planted case where it was nearly lost.

Mutation testing never runs these tests. Stryker asks Vitest for the tests
related to the file it rewrites, by import, and a test that reads `src/` from
disk imports none of it. Asked for the tests related to every file in `src/`,
Vitest answers with 634 files and none of these. So no check here allows for a
rewritten file.

Half of `client-bundle` had nothing left to find: it looked for `XMLParser`,
from a package the app no longer uses. The rule is now about any package.
Two of the four `one-owner-rules` rows only look for a name, where text missed
nothing; they moved with the file.

Left: `d1-access` (named in an owner's config). `system-account` and
`api-thrown` waited for the iOS API branch and went with group 2.
`server-fn-path-reader` stays text: it looks for a word in a string.

## Group 2: what a server function's body does

Seven tests and the two that waited, 0 hits on main. They share
`server-functions.ts`: every server function and route handler with the names
it writes and the calls it makes, each by the name its own module gives it.
`parsed-input.ts` follows a function's input schema, and `operation-source.ts`
reads the API's rows.

| converted                         | what the old test missed, and the new one catches                                                        |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `verification-class`              | a gate named and never called, a key taken off by `.omit`, a stale-press test in a group that is skipped |
| `terms-exempt`                    | an exempt gate under another name                                                                        |
| `post-functions-take-input`       | a validator inside the handler, a builder under another name                                             |
| `server-functions-declare-method` | a builder under another name or with a type argument                                                     |
| `ops-are-shared`                  | a call in a template's hole, another module's function of the same name                                  |
| `api-parity`                      | a function whose builder has another name                                                                |
| `server-functions-are-glue`       | a ternary with its markup second, `["map"]`, code in a template's hole, zod under another name           |
| `system-account`                  | a runner table taken with the whole schema, by `@/` or handed on; a floor that is only in a comment      |
| `api-thrown`                      | a class that extends one of the app's own errors, or has a type parameter                                |

`api-parity`, `api-thrown` and `server-functions-are-glue` import app code that
needs Workers, so each is two files. The live half keeps the old name.

- **`api-parity`**: the source half reads the operations' ids and gates from
  their rows, and the live half holds the running table to the same list.
- **`server-functions-are-glue`**: the live half holds the config's exclusions
  to exactly the files that can't be imported; the source half reads those.

A gate that is named and not called has no class, so no table row can pass it.
`checkCurrentPassword` is the exception: three functions hand it to the code
that asks it.

`run-conditions-writers` passed on an empty scan. It no longer does.

**Not read, as before:** a route that only answers a request (`.ts`) is outside
the glue rule. One of the twelve has an `if`: the closet photo's 401.

## Group 3: routes and markup

Nine tests. `routes.ts` reads each page route's options, and `drawing.ts` follows
what a component draws, one state at a time. `drawing.ts` is
`one-h1-per-component`'s own reader, moved out so three tests share it.

| converted                | what the old test missed, and the new one catches                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `bell-routes`            | a bell built in the page while its loader's goes unused; a page handed the bell by another name |
| `signed-in-routes`       | a check whose answer is caught or not waited for                                                |
| `open-source-route`      | the page wired as something other than the route's `component`                                  |
| `one-h1-per-route`       | a heading in one state and none in another; the same headed component twice                     |
| `routes-stamp-hydration` | a state with no shell; a shell only an unused component wears                                   |
| `forms-use-primitives`   | a bare form in a file that wires another, or that calls the hook and never uses it              |
| `no-disabled-attribute`  | `["disabled"]`, `{disabled}`, `setAttribute("disabled", …)`                                     |
| `failure-path-is-static` | anything written between `PendingLabel` and the next exported component                         |
| `targets-and-focus`      | a target in one state of two, `event.target` read as the class, a label round what it is handed |

**`outline-none` was never checked.** The old case asked whether an array held
the exact text `"outline-none"`, which no source does. Read properly, `src/` has
one: the API tokens list, which takes focus after a revoke. It hides nothing,
because the ring's rule is unlayered and beats a utility, so the test names it
as the one exception and refuses any other.

**Two lists are gone.** A shell is any component that calls `useHydrated`, and
`NoRunnerHere` needs no exception now that each state is read alone.

**A gate is given the session itself.** `viewerContext` takes `getSession` and
`requireSignedIn` takes `await getSession()`, with nothing round either;
`requireSession` takes the location alone.

**A variable counts where it is read.** Markup in a variable is drawn by the
states that read it, and either side of `??` or `||` is one or the other. A
heading or a shell in a `let`, a pattern or a pushed list throws, because the
code doesn't say where it is drawn. `src/` has none.

**No longer refused:** a screen with one `<h1>` in each of two states that never
show together. The per-component test already allowed it (#1364).

## Group 4: one statement's shape

Four tests. Nothing on main breaks a rule.

| converted                 | what the old test missed, and the new one catches                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `daily-upkeep`            | the two export queues' consumers swapped; a job whose name comes from the wrong export                |
| `email-link-landings`     | `origin + "/a"`, `new URL("/a", origin)`, `PUBLIC_ORIGIN`, `origin()`, an origin held in a constant   |
| `hold-moves-one-way`      | a stamp held to unset _or_ something else; a spread of part of a value; a type another function gives |
| `server-fn-request-check` | options given in one case of two, or written and never given                                          |

- **`as-written.ts`** says whether wiring is written as the test spells it,
  whatever its spacing and its imports' names. It is for the two files no test
  can import.
- **`email-link-landings`** reads five places the old one didn't, none of them a
  link we email. Each is listed with why. It still imports `route-decisions`,
  so Stryker runs it, and it reads rewritten files too.
- **`hold-moves-one-way`** had passed `...settle` on the first `settle: {` in the
  file, which was a value at another call. It now reads the type.

**Four more shapes of a heading.** `drawing.ts` now reads a constant or a
component any call built, bar the file's `Route`; a tag whose name is a
variable; a component called as a function, from this file or another; and it
throws on `Object.values` of screens, since it can't say which are drawn. A
component handed on as a prop counts where it is handed.

Not followed: a table one file re-exports under a new name, or a constant that
holds an origin under a name that doesn't say so in another file.

## Leaving the Workers runtime

All 55 tests that ran there were run in plain Node as they are. 50 pass. Five
import app code that needs Workers bindings and stay: `api-parity`,
`api-thrown`, `password-change-is-server-side`, `sign-up-placement`,
`server-functions-are-glue`. A parser can't load in Workers, so the four of
those with a "parse" rule are split: the source half moves, the live half stays.

**Moved: 15 tests that read text**, by renaming: `accent-ink`,
`acceptance-catalog`, `annotations-are-not-copy`, `audience-only`,
`contact-addresses`, `deferred-frozen`, `dependabot-ignores`,
`fallow-ignore-has-reason`, `init-drift`, `install-scripts`, `measures`,
`opacity-encodes-nothing`, `route-tree-registration`, `server-fn-path-reader`,
`voiceover-script-transcripts`.

Two read only some of `src/`, and now read all of it: `opacity-encodes-nothing`
and `accent-ink` skipped `src/router.tsx`, `src/named-not-found.tsx` and, in the
first, every `.ts` file. Neither finds anything new. An empty scan fails in all eleven that use a
glob; the other four import the files they read by name.

**Stay:** `d1-access`, `palette-only`, `acceptance-sabotage` and
`lockfile-shape` (named in configs only the owner changes), `mutation-config`
(named in `stryker.conf.json`), `harness-timeouts` (named in
`vitest.config.ts`) and `workflow-floor` (an open pull request edits it).

The 15 alone, wall-clock on a 4-core cloud machine: 18.5 s in Workers, 9.5 s in
Node. The whole folder: 104 s before, 94 s after.

Before any of this, measured alone on a 4-core cloud machine, wall-clock:

|                              | today                  | after all moves                       |
| ---------------------------- | ---------------------- | ------------------------------------- |
| tests in the Workers project | 98 to 107 s (55 files) | 30 s (5 files)                        |
| the ones that moved, in Node |                        | 19 s (47 files) and 3 s (this PR's 3) |
| tests already in Node        | 57 to 58 s (42 files)  | the same                              |
| **total**                    | **about 160 s**        | **about 110 s**                       |

The tests' own work is under 6 s of the Workers figure; the rest is starting a
Worker and its databases per file. This PR's three went from 10.5 s to 3.4 s.

## Contract touches, tests, issues

Schema, routes, bindings, screens: **none**. The three tests are in the `node`
project, and each holds the shapes above as made-up files, beside shapes it
must leave alone. Relates to #1663, which stays open.

## Open questions

1. Go on with the four "parse" groups, one PR each, in the order above?
   Recommended: yes.
2. Move the tests that stay text into Node by renaming them to
   `*.node.test.ts`, in one PR? Recommended: yes. `d1-access`, `palette-only`,
   `acceptance-sabotage` and `lockfile-shape` are named in configs only the
   owner changes, so those need a grant. `mutation-config` is named in
   `stryker.conf.json`, where an edit makes every stored mutation report stale,
   so it stays where it is. **Done**, see above.
