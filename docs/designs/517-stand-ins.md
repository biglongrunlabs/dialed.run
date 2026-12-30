# Design: 517 stand-ins for the last three outside services (#2438)

## Problem

A browser suite run still asks three services for real: Strava, when the
journey disconnects; the breached-password range API, on every sign-up and
reset; and unpkg, for the React the design boards load. Any of them can
fail a run that has nothing to do with it. This is the first of two pull
requests: it answers all three on the machine. The second makes every
other request to a real site fail at once, by name.

## Approach

- **One rule for where a service is asked.** `src/lib/stand-in-origin.ts`
  takes a setting, the app's own address and the service's. It gives the
  setting's origin only when that and the app's own address
  (`BETTER_AUTH_URL`) are both plain `http` on this machine, read by
  `lib/local-hosts.ts` as auth reads it. A deployment's address is `https`,
  so there the settings do nothing. Turnstile and Garmin, which had rules
  of their own, use it too; Turnstile keeps its second condition, the
  always-pass test secret.
- **Two new settings**, `STRAVA_API_ORIGIN` and `PWNED_PASSWORDS_ORIGIN`,
  written into each e2e server's own vars (`e2e/garmin/stub-origin.ts`,
  design 516). Its stub answers Strava's revoke as Strava documents it, and
  a range of padding rows, which match no password. The stub now listens on
  127.0.0.1 only and caps the bodies it reads.
- **No key reaches a run.** The same vars blank the keys of the services
  with no stand-in, so a laptop whose `.dev.vars` holds real ones sends as
  little as CI, which has none.
- **The boards' React, ReactDOM and Babel** are test-only packages at the
  versions the boards pin, under names of their own (`board-react`), since
  the app is on React 19. The browser still checks each file against the
  board's hash. A board that asks unpkg for anything else fails, by address.
- **The registry says so.** Every row of `eslint/fetch-sinks-data.ts` has
  `movedBy` or a written `notMoved`; the type asks for one.

An aliased package is named in three more places: the lockfile lint's list,
`lockfile-shape.test.ts`'s, and the list `/open-source` reads, whose script
now credits a tool under the name `package.json` gives it.

Dependabot leaves aliased packages alone, so the three need no `ignore`
entry. `board-packages.node.test.ts` fails when a design import moves a
version.

## Contract touches

- Schema, routes, bindings, queues, crons, screens: **none**.
- Two optional vars in `src/env/env.d.ts`, which no deployment sets.
- `package.json`: three devDependencies, and one `overrides` entry, because
  ReactDOM 18 asks for React 18 beside it.

## Test plan

- unit: `stand-in-origin` (what is taken, and each thing that is not), and
  each service's address through its own wiring.
- node: every `movedBy` setting is set by e2e and by no deployed file; the
  stub's answers, read by the app's own client where Node can load it; the
  board files' hashes against `design/support.js`.
- e2e: no new spec. The Strava journey's disconnect, every sign-up and the
  conformance specs run on the stand-ins.

## The second pull request: one door, and refusal

A test that asks for a real site fails at once with the site's name.

- **One file calls the global `fetch`**: `src/lib/outbound.ts`, which the
  lint rule holds. Each file that asks a service takes its `fetch` as a
  required parameter, so a caller that forgets the door does not compile,
  and the shell that reads the bindings hands it
  `outboundFetch(env, "<name>")`. The registry names each row's shell and
  name, and `fetch-sinks.node.test.ts` reads both against the source.
- **`OUTBOUND_STAND_IN` can only refuse.** Set beside an app address on this
  machine, it refuses every address that is not on this machine too, and
  hands redirects back unfollowed. A deployment's address is `https`, so
  there it does nothing, and a test holds that no deployment names it.
- **A refusal fails the test even when the caller goes on without an
  answer.** The door tells the worker's stub the host and the caller, never
  the address, which can carry a token. `e2e/support/outside-requests.ts`
  reads the stub's list as each test ends. A name no real site can have
  (`.invalid`, `.example`, `.test`) is refused and not counted: a journey
  pastes one when it wants a read that fails.
- **The browser** sends everything but this machine to a port nothing
  listens on (`playwright.config.ts`), and the same fixture fails the test
  whose page asked. Not `context.route`, which slows every page load.
- **The first full run found one more**: each design board asks Google Fonts
  for a stylesheet. The app's faces were added to the board after it, under
  the same names, but Google's are declared a weight at a time and the
  browser drew most text in those. It is answered empty now, so board and
  app are drawn in the same files. What the specs compare did not move:
  the text, its order and rows, and the weight, size and colour declared.
- **The `ui` and `node` projects** refuse as the `worker` project does. A
  `node` test may still ask a server it started on this machine.
- **Links a runner pastes** keep their own check, which runs before the
  door and refuses this machine.

What the door does not see: a package's own requests. Read from their
source, `toucan-js` sends nothing without a DSN, and `better-auth` asks
Google only with a Google client, which e2e does not set. MediaPipe's one
logging address is blocked by the page's policy. The local runtime's
request to Cloudflare for `request.cf` is turned off in
`e2e/support/serve.sh`. The Vite plugin asks npm for its latest version
only when it warns that the compatibility date is too new for it.

The `browser` project, which tests in Chromium, is not covered.

Tests: `test/lib/outbound.test.ts`, `test/platform/outbound-callers.test.ts`
(every caller, refused by name), `test/platform/refuse-real-sites.node.test.ts`
and `test/e2e-support/outside-requests.node.test.ts`.

## Issues

- #2438.

## Open questions

None.
