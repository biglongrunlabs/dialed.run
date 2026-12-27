# Design: 479 a barrel stops filling the first load (`first-load-barrels`)

> #854, with #1713 to follow. Owner's go-ahead, 2026-12-27.

## Problem

Every visitor downloads the first load before the page responds. It grew from
about 505 KB on 2026-09-30 to 651 KB (the code alone, as built). About 103 KB
of that is our own code. The 280,000-byte entry budget #854 names is gone:
`check:bundle` has weighed the whole first load since #1679.

Much of the growth is code the first page never runs. The entry imports a few
names from barrels (`ui/index.ts` above all), and the bundler must assume that
every module behind a barrel does something at load. So it keeps them all with
the entry, though only later pages use them.

## Approach

`"sideEffects": ["**/*.css"]` in `package.json`: our modules do nothing at
load but declare, so one whose exports a page doesn't use can be left out.

| what was marked             | first load, code alone | saved  |
| --------------------------- | ---------------------- | ------ |
| nothing (main)              | 650,798                |        |
| `ui/index.ts` alone         | 613,502                | 37,296 |
| the modules' barrels alone  | 640,693                | 10,105 |
| all of `src/` (this change) | 602,333                | 48,465 |

Over the 65 pages, each downloads 6 to 14 KB less (Brotli), 12 KB at the
median, and a page's scripts come as more, smaller files: 9 at the median,
where there were 4.

**Not a dynamic import**, which #854 suggested: nothing large is left that a
page could wait for. Better Auth and TanStack Query went in #1712, and the
owner kept `SystemState` in the first load.

**The risk** is a module imported only for what it does at load: the build
drops it, silently. `src/` has none, and a test refuses one.

The budget falls from 674,000 to 627,000: the new figure, 608,281, plus the
same ~3%. Main's 654,536 is over it, so losing the setting fails the build.

## Contract touches

None: no schema, route, binding or screen.

## Test plan

- node: `test/architecture/side-effect-imports.node.test.ts`. It reads files
  and renders nothing.
- `check:bundle` fails with the setting removed (run by hand, in the PR).
- The production-build browser specs, unchanged.

## Issues

- Closes: #854.
- Opens: none. `zod/mini` stays #1713, with its own design doc.

## Open questions

None.
