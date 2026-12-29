# Design: 507 release-settings

## Problem

Thirteen settings in `deployment-config.ts` are needed by the site now, and
only three of them fail `/api/health`. A release missing one of the others
went out, and the next daily digest named it. The owner wants the release
refused instead (#2441, 2026-12-28).

## Approach

- **Health is stricter in production.** `/api/health` answers 503 when a
  value marked `yes`, `before friends` or `before public` is missing or
  blank and the Worker's own address is production's
  (`sentryEnvironmentFor`). Dev and CI's e2e set their own address and keep
  the three that fail everywhere. `strongly` never counts: a missing error
  reporter must not hold back a fix (owner, 2026-12-28).
- **No new deploy step.** The smoke test already requires 200 from the
  uploaded version at 0%, and `promote` puts the old version back.
- **The live site's health fails too** (owner, 2026-12-28), so a value lost
  later shows at once. The site keeps serving: nothing restarts or rolls
  back on this answer.
- **Who is told the names.** A stranger still gets `ok`, `version` and `at`.
  The smoke test's log is public, so it says only where to look. The Worker
  reports the names, never a value, to Sentry, or to Workers Logs with no
  `SENTRY_DSN`. The report isn't limited to production, because a Worker
  without `BETTER_AUTH_URL` doesn't count as production.
- **At most one report an hour** for one version and one set of names, by a
  count in `rate_limits` (`health-missing`), since anyone may ask for the
  URL. If the count can't be made, the names go to the Worker's log.
- **Auth that won't start is an unhealthy answer.** The route asks who is
  signed in first, and auth throws without its own settings, so the request
  used to end before health ran. Now it answers 503, and the names go out.

## Contract touches

- Schema, bindings, queues, crons, routes, workflows: **none**.
  `rate_limits.kind` gains a value; the column has no database check.

## Test plan

- worker `test/ops/health.test.ts`: each of the thirteen missing, and
  blank, fails production's health; the other levels don't; a development
  address keeps its three; a stranger learns no name; the report's names,
  its hour, and its fallbacks; auth that throws.
- node `test/ops/deployment-config.node.test.ts`: which levels count.
- worker `test/email/rate-limit-kinds.test.ts`,
  `test/account/purge-coverage.test.ts`: the new count's subject and sweep.

## Issues

- Closes: #2441.
- Opens: none.

## Open questions

None.
