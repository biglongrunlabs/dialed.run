# Design: 403 sign out everywhere, and the runner's handle, on `/v1`

> Lane 33a, wave 33. The app's You and Settings screens need both.
> Builds on designs 370 (the app's sessions) and 378 (the account reads).

## Problem

The app can end its own session and no other. On the web, "Sign out everywhere"
is a call to Better Auth from the browser, not a server function, so the parity
gate never listed it as missing. And `GET /v1/account` answers the address but
not the handle, which the app's "Signed in as @…" row shows.

## Approach

**`signOutEverywhere`**: `POST /v1/auth/sign-out-everywhere`, no body, answers
`{ signedOut: true }` as `sign-out` does.

- It ends every session of the runner's, the web's and the caller's included:
  both instances keep them in the one table. The bearer that asked is
  `AUTH_REQUIRED` from the next request on.
- It also withdraws an open change-email link, as the web's does. One D1 batch
  holds both writes, so neither happens alone. (The web's are two steps, the
  link first, since Better Auth ends the sessions itself.)
- Its gate is sign-out's, `requireUserIdWhileLeaving`: a runner who is behind on
  the terms, or inside their deletion's week, may still end their sessions, as
  on the web.
- It creates nothing. A repeat finds no session and is refused `AUTH_REQUIRED`,
  which an app that lost the first answer reads as signed out. The batch is held
  to the session that asked still being there, so a copy of the request that
  lands late is refused the same way and never ends a sign-in made since.
- **Read tokens keep working**, as design 346 rules for the web. The web lists
  the live ones beside the button. The app has no read of them, so its screen
  should say they are managed on the web.

**`handle` on `GET /v1/account`**: optional, left out before the runner has one.
It is `handle`, the wire's word on a kit's runner, and not `username`, so the API
has one name for it. The row then mirrors `usernameQuery` too, and both reach
`usernameOf` through `account/ops`.

## Contract touches

Additive: one operation, one optional member. No schema, binding or migration.
`openapi/v1.json` and the model's structure are generated again; no flow's story
changes.

## Test plan

- Every session of the runner's ends, on both instances; another runner's stays.
- The open change-email link goes; another runner's stays.
- A leaving runner is let through, and the row names sign-out's gate, whose own
  tests hold the terms. A row that is gone, a forged bearer, an expired one and one past the cap are refused alike.
- A read token still reads afterwards.
- `/v1/account` with a handle and without one.
- An acceptance spec, on the web's sign-out everywhere and the app's: two devices
  of one runner end together, and another runner's session stays.

## Issues

None filed. The contract job (`scripts/api-contract.sh`) leaves the operation
out, as it leaves out sign-out: it would end the session the other rows read with.

## Open questions

None.
