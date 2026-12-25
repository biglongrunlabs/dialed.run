# Design: 420 a limiter for the app's sessions

> Lane 33a, wave 34. API-09b (#1909), `docs/ios/workplan/02-api.md`.
> Builds on designs 346 (the token limiter) and 370 (the app's sessions).

## Problem

A read token may make 60 requests a minute. A signed-in app has no limit of its
own: a loop in the app, or a bearer someone else holds, can read the database
as fast as it can ask.

## Approach

**`API_LIMITER`**, a second rate-limiting binding (owner, 2026-12-23): 600
requests a minute, keyed by the session's id.

- **600**, because every photo is a request, and a first scroll through a large
  closet asks for hundreds. Counts are approximate and per Cloudflare location.
- **After the gate**, as the token's is, so a refused bearer is a 401 and a
  made-up one counts against nobody. By the session, not the runner, so a runaway
  phone does not stop the runner's other one.
- **Every session row takes it, except the two that sign out** (owner,
  2026-12-25). Past it the answer is `RATE_LIMITED`: 429, `Retry-After: 60`, and
  nothing is read or written. `sign-out` and `signOutEverywhere` neither ask it
  nor count towards it, so a runner can always end their sessions. Each says so
  in its row (`skipsLimit`).
- **A limiter that throws** is a reported 500, as the token's is.
- **On an https origin alone**, by `LimitsPosture`, as Better Auth's limiter is.
  The contract job sends about 4,700 requests in five minutes on one session,
  against a local Worker that enforces bindings: most would be 429s, which the
  document allows, so the job would pass having checked little. The token's
  limiter takes the same rule: its three busiest reads were mostly 429s there.

### No anonymous limiter (owner, 2026-12-23)

The plan has one keyed by address (S-07). It would hold one row, `meta`, a
constant that reads no database. Sign-in keeps Better Auth's limit, whose 429
already carries `Retry-After`; the zone's rule bounds an address (#1700); and
Cloudflare advises against keying by address, which phones on one network share.
So a test lists every row that takes no credential with what limits it, and a
new one fails until it says.

## Contract touches

- Schema changes: **none**.
- New bindings: `API_LIMITER`, namespace `1002`, in `wrangler.jsonc` and the
  test config. Approved by the owner, 2026-12-23. A namespace id is unique to
  the account.
- `openapi/v1.json`: every session operation but the two that
  sign out can answer `RATE_LIMITED`.
- Diagrams: none draws a session's request.

## Test plan

All vitest, `worker`.

- `test/api/rate-limit.test.ts`: asked by the session's id; its answer is the
  answer; not asked on plain http; the Worker's binding by default.
- `test/api/session-frame.test.ts`: asked once the gate lets a session through,
  and never for a refused one; past it, 429 with `Retry-After`, and the row is
  not run. A row that skips the limit runs past it, and is not counted.
- `test/api/openapi.test.ts`: such a row documents no 429.
- `test/api/operations.test.ts`: each row that takes no credential, and its
  limit; the rows that skip the session's limit are the two that sign out.
- `test/bindings-conformance.test.ts`: both limiters in both configs, and the
  one module that reads each.

## Issues

- Closes: #1909.

## Open questions

None.
