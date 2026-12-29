# Design: 501 the browser specs use the server's own database

## Problem

A page load in the browser suite sometimes failed with `database is locked:
SQLITE_BUSY` (#2437). The specs seed and read the local D1 from their own
process while the server under test has the same SQLite file open. The specs
retry a locked database; the server does not, and should not learn to for a
lock only the test setup makes.

## Why it happens

Measured on the built app by holding a lock from a third process:

| what another process holds                 | the server's write    | a page load |
| ------------------------------------------ | --------------------- | ----------- |
| nothing                                    | lands                 | loads       |
| a write, uncommitted                       | `SQLITE_BUSY` in 4 ms | 500         |
| the whole file, as an open or a close does | not tried             | 500         |

- The local runtime never waits for a lock. It answers at once.
- The runtime closes a database it has not used for about 10 seconds and opens
  it again on the next page. Opening needs the lock too, so even a page that
  only reads can fail.
- #2180 kept the specs' runtime open between calls and closed it later. That
  close no longer came while the test waited for it, so it could land under a
  page load, and calls became more frequent. It moved the lock rather than
  removing it.

## Approach

**One connection.** Wrangler's dev and preview servers have an HTTP door onto
their own storage, the Local Explorer (`/cdn-cgi/local/explorer/api`).
`e2e/support/server-storage.ts` is a `D1Database` over it, so `withLocalDb` and
the photo helpers run on the server's connection and take their turn with the
page's statements. Nothing is added to the Worker, and a deployed one has no
such path. `playwright.config.ts` tells the helpers the server's origin.

The door binds text alone, so `asQuery` writes any other value into the SQL as
the literal D1 would have bound (a number is a REAL).

Without Playwright there is no origin: the iOS seed server still opens the
files, with the retry it has today.

**The other idea, the server waiting for the lock, is not available.** The
runtime refuses `PRAGMA busy_timeout`, and neither Wrangler nor the Vite plugin
has a setting for it.

**Risk:** the Explorer's API is Cloudflare's to change. If an update moves it,
every spec that seeds fails at once with the server's answer in the message.

## Contract touches

None: no schema, route, binding or screen.

## Test plan

- `test/e2e-support/server-storage.node.test.ts` (vitest): `asQuery`, and a
  scan that only the two helpers open the files.
- `e2e/support/local-db.spec.ts` (Playwright, since it needs the server): a
  value of each kind, a batch as one transaction, and a refusal's reason.
- The lock itself is a matter of milliseconds, so no test asserts it. The PR
  has the counts, from repeated runs of the same load before and after.

## Issues

- Closes: #2437.
- Relates to: #461, #859, #2180.

## Open questions

None.
