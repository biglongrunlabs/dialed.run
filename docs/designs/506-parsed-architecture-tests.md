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

| group                                         | tests                                                                                                                                                                                                                                                                                                               | plan                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Parse: who names or imports what**          | `api-thrown`, `client-bundle`, `d1-access`, `one-link-rule`, `one-owner-rules`, `password-change-is-server-side`, `request-gates`, `runner-purges`, `seed-server-stays-out`, `static-bucket`, `system-account`; in Node already: `fetch-sinks`, `side-effect-imports`, `weather-rows`, `lint-tests-outside-stryker` | **done**, bar the three below                        |
| **Parse: what a server function's body does** | `api-parity`, `ops-are-shared`, `post-functions-take-input`, `server-functions-are-glue`, `server-functions-declare-method`, `terms-exempt`, `verification-class`                                                                                                                                                   | one PR: they share `serverFunctionsIn` and `classOf` |
| **Parse: routes and markup**                  | `bell-routes`, `failure-path-is-static`, `forms-use-primitives`, `no-disabled-attribute`, `one-h1-per-route`, `open-source-route`, `routes-stamp-hydration`, `signed-in-routes`, `targets-and-focus`                                                                                                                | on `jsx-tree.ts`                                     |
| **Parse: one statement's shape**              | `daily-upkeep`, `email-link-landings`, `hold-moves-one-way`, `server-fn-request-check`                                                                                                                                                                                                                              | last                                                 |
| **Stay: class names**                         | `accent-ink`, `measures`, `opacity-encodes-nothing`, `palette-only`                                                                                                                                                                                                                                                 | the rule is about a word in a string                 |
| **Stay: words, comments, generated code**     | `annotations-are-not-copy`, `audience-only`, `contact-addresses`, `fallow-ignore-has-reason`, `route-tree-registration`, `server-fn-path-reader`, `sign-up-placement`                                                                                                                                               | the rule is about text                               |
| **Stay: not `src/`**                          | the tests of workflows, lockfile, docs, configs and acceptance specs, and every `ios-*`                                                                                                                                                                                                                             | YAML, JSON, Markdown, Swift                          |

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

Left: `d1-access` (named in an owner's config), `system-account`, which the
iOS API branch changes, and `api-thrown`, which follows with it.
`server-fn-path-reader` stays text: it looks for a word in a string.

## Leaving the Workers runtime

All 55 tests that ran there were run in plain Node as they are. 50 pass. Five
import app code that needs Workers bindings and stay: `api-parity`,
`api-thrown`, `password-change-is-server-side`, `sign-up-placement`,
`server-functions-are-glue`. A parser can't load in Workers, so the four of
those with a "parse" rule are split: the source half moves, the live half stays.

Measured alone on a 4-core cloud machine, wall-clock:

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
   so it stays where it is.
