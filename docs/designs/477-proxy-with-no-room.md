# Design: 477 a proxy with no room

## Problem

A bulk paste is one queue job a link (#1431). Nothing capped how many ran at
once, so a 50-link paste could ask Firecrawl for more than its plan allows.
Its 429 was treated as the page refusing: the link was lost for the day, its
one proxy call was spent, and a piece saved from it asked the busy proxy
again at once.

## Approach

- `wrangler.jsonc`: `max_concurrency: 2` on `dialed-enrichment`, which is
  what the Free plan runs at once (owner, 2026-12-27). Raise it with the plan.
- `ProxyBusyError` (`bounds.ts`), a `PageFetchError`: Firecrawl's own 429, or
  its 402 when the credits are gone. A 429 the shop gave the proxy comes
  inside the envelope and is still the page's failure.
- On it, the subject's proxy call for the day is given back. The day's shared
  count (150) keeps the call, which bounds how often a busy proxy is asked.
  - A product's try still fails, since the hourly sweep re-drives it, but its
    link is not recorded as not read.
  - A link's read stays `pending` for the hourly sweep, since nothing
    re-drives a failed one. A product a save named waits with it.

No queue delay is used: the sweep already re-sends what is owed, and with two
jobs at a time its re-send is paced too.

**The cost:** with two at a time, the last links of a big paste can land after
the two-minute deadline. They show as needing the runner, then fill when the
read lands. The deadline itself is unchanged.

## Contract touches

- Schema changes needed: **none**
- New route files: none
- New bindings/queues/crons: none new; one setting on a bound consumer,
  granted by the owner, 2026-12-27
- Screens implemented: none

## Test plan

All vitest, `worker`:

- `firecrawl.test.ts`: 429 and 402 say the proxy had no room; a shop's 429
  through the proxy and a 502 do not.
- `consume.test.ts`: the product's try fails, its link is untouched, and the
  next try asks the proxy again.
- `link-reads.test.ts`: the read stays `pending`, its product is not sent, and
  the re-send reads it.
- `bindings-conformance.test.ts`: the consumer runs two at once.

## Issues

- Closes: #1431
- Opens: none. Telling the outcomes apart in the logs is #1743.

## Open questions

None.
