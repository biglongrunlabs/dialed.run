/**
 * The sweeps of auth rows kept past any use. Daily: expired sessions, and tries
 * at the current password. Hourly: Better Auth's rate-limit counts, and its
 * expired sign-in states and reset links.
 *
 * The dispatch imports them through this sub-module's door, because
 * `auth/index.ts` pulls the framework, which no test can load.
 */
import { inArray, lt } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import { rateLimit, session, verification } from "../../../db/schema-auth";
import { passwordAttempts } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { nowSeconds } from "../../../lib/now";
import { deleteInBatches } from "../../../lib/sql/batched-delete";
import { PASSWORD_ATTEMPT_WINDOW_S } from "../password-check";

type Db = ReturnType<typeof drizzle>;

const DAY_S = 24 * 60 * 60;

/**
 * How long an expired session row is kept before the sweep deletes it.
 *
 * **Nothing can use the row once it has expired**: Better Auth refuses it
 * before any refresh could extend it, and no cookie cache or secondary storage
 * holds a copy. Better Auth deletes one only when someone presents it, so a
 * session nobody comes back to would stay for good.
 *
 * So any margin is safe. Thirty days is the owner's, and it bounds how long an
 * IP address and a browser outlive their session (the privacy policy's "Session
 * records" row).
 */
const SESSION_KEPT_S = 30 * DAY_S;

/**
 * How long a password-try count is kept after its window ends. A day is margin
 * only: the upsert restarts a lapsed window at one, as an insert would, so the
 * sweep cannot change a verdict.
 */
const ATTEMPTS_KEPT_S = DAY_S;

/**
 * How long a Better Auth rate-limit count is kept after its last request. Its
 * longest window is a minute, and a count past its window is reset to one by
 * the next request, which is the row an insert makes once this one is gone. So
 * the sweep cannot change a verdict, and a day is margin only. Better Auth
 * prunes lapsed counts itself only when some lapsed count is used again.
 */
const RATE_LIMIT_KEPT_S = DAY_S;

/**
 * Delete expired sessions past their thirty days and password-try counts
 * a day past their window, in one batch: one policy, so a failure leaves
 * both for tomorrow rather than part. Re-runnable (law 1): a second pass
 * finds nothing past either cutoff. Each reads through its own index
 * (`session_expires_at`, `password_attempts_window`), not a scan. Better
 * Auth's own counts are `sweepExpiredCounts`'s.
 */
export async function sweepExpiredAuthRows(
  db: Db = coreDb(),
  now = nowSeconds(),
): Promise<void> {
  // `expires_at` is a timestamp column: drizzle stores the Date in seconds.
  const sessionsBefore = new Date((now - SESSION_KEPT_S) * 1000);
  const attemptsBefore = now - PASSWORD_ATTEMPT_WINDOW_S - ATTEMPTS_KEPT_S;
  await db.batch([
    // batch-unguarded -- a sweep: with no session past its thirty days there is
    // nothing to delete, and the other delete reads nothing of this one
    db.delete(session).where(lt(session.expiresAt, sessionsBefore)),
    // batch-unguarded -- a sweep: with no count a day past its window there is
    // nothing to delete, and the sessions' delete reads nothing of this one
    db
      .delete(passwordAttempts)
      .where(lt(passwordAttempts.windowStartedAt, attemptsBefore)),
  ]);
}

/**
 * The most statements one `sweepExpiredCounts` call sends. A backlog
 * larger than this is worked down over later firings.
 */
export const COUNT_SWEEP_PASSES = 20;

/**
 * Delete Better Auth's rate-limit counts a day past their last request,
 * through `rate_limit_last_request`. Run on every hourly firing.
 *
 * **In batches of `batch`** by id, one statement each, until a statement
 * deletes fewer, and at most `passes` statements a call, so one call
 * always ends inside D1's time for a query. Re-runnable (law 1).
 */
export async function sweepExpiredCounts(
  db: Db = coreDb(),
  now = nowSeconds(),
  batch = STATE_SWEEP_BATCH,
  passes = COUNT_SWEEP_PASSES,
): Promise<void> {
  // `last_request` is epoch milliseconds, as Better Auth writes it.
  const spent = lt(rateLimit.lastRequest, (now - RATE_LIMIT_KEPT_S) * 1000);
  await deleteMatching(db, rateLimit, rateLimit.id, spent, batch, passes);
}

/**
 * Delete the rows of `table` matching `where`, `batch` at a time picked by
 * `id`, one statement each, for at most `passes` statements.
 */
async function deleteMatching(
  db: Db,
  table: SQLiteTable,
  id: SQLiteColumn,
  where: SQL,
  batch: number,
  passes: number,
): Promise<void> {
  await deleteInBatches(
    async () => {
      const some = db.select({ id }).from(table).where(where).limit(batch);
      const result = await db.delete(table).where(inArray(id, some));
      return result.meta.changes;
    },
    batch,
    passes,
  );
}

/**
 * The most rows one statement of either hourly sweep deletes, so each stays
 * short, well inside D1's limit on one query's time, however many rows a burst
 * left.
 */
export const STATE_SWEEP_BATCH = 10_000;

/**
 * The most statements one `sweepExpiredStates` call sends. A backlog
 * larger than this is worked down over later firings.
 */
export const STATE_SWEEP_PASSES = 20;

/**
 * Delete Better Auth's `verification` rows whose expiry has passed: a Google
 * press's state and a reset link. Run on every hourly firing.
 *
 * **An expired row is dead**, so no margin is kept: Better Auth refuses it.
 * Re-runnable (law 1). In batches of `batch`, at most `passes` statements a
 * call; the cutoff is fixed for the run, so rows that expire meanwhile wait for
 * the next firing.
 */
export async function sweepExpiredStates(
  db: Db = coreDb(),
  now = nowSeconds(),
  batch = STATE_SWEEP_BATCH,
  passes = STATE_SWEEP_PASSES,
): Promise<void> {
  // `expires_at` is a timestamp column: drizzle stores the Date in seconds.
  const expired = lt(verification.expiresAt, new Date(now * 1000));
  await deleteMatching(
    db,
    verification,
    verification.id,
    expired,
    batch,
    passes,
  );
}
