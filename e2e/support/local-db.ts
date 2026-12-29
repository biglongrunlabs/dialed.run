import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";

import { LockRetryingDatabase } from "./busy-retry";
import { serverOrigin } from "./server-origin";
import { ServerDatabase } from "./server-storage";

/**
 * Handles onto the same local D1 databases the dev server reads. Verified
 * bidirectional: rows written here are visible to `wrangler d1 execute
 * --local` and to the running dev server, and rows the dev server writes
 * (a signup, say) are readable here.
 */
export interface LocalDatabases {
  core: DrizzleD1Database;
  weather: DrizzleD1Database;
}

/**
 * Seeds e2e state by writing through Drizzle and the real schema, rather
 * than hand-written SQL that would bypass the contracts in
 * `src/lib/contracts.ts` and rot against schema changes.
 *
 * This runs in Node, NOT in the Worker — `src/env` re-exports
 * `cloudflare:workers` and cannot be imported here. `getPlatformProxy`
 * opens the bindings from `wrangler.jsonc` directly, so nothing test-only
 * is added to the deployed Worker.
 *
 * Under Playwright there is a server to ask, and every statement goes
 * through it (`./server-storage`): a second process on the same SQLite file
 * makes the server's own statements fail (#2437).
 *
 * Outside it (the iOS seed server) this opens the file, and every statement
 * retries, briefly, while the Worker holds the database's lock
 * (`./busy-retry`).
 *
 * Always dispose: a leaked proxy keeps the process alive and Playwright
 * hangs after the last test.
 */
export async function withLocalDb<T>(
  fn: (db: LocalDatabases) => Promise<T>,
): Promise<T> {
  const origin = serverOrigin();
  if (origin !== undefined) {
    return fn({
      core: drizzle(new ServerDatabase(origin, "DIALED_CORE")),
      weather: drizzle(new ServerDatabase(origin, "DIALED_WEATHER")),
    });
  }
  const { env, dispose } = await getPlatformProxy<Env>();
  try {
    return await fn({
      core: drizzle(new LockRetryingDatabase(env.DIALED_CORE)),
      weather: drizzle(new LockRetryingDatabase(env.DIALED_WEATHER)),
    });
  } finally {
    await dispose();
  }
}
