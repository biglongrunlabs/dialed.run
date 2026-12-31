/**
 * The data export's hourly upkeep: expired ZIPs deleted, old failures
 * forgotten, lost sends sent again. Re-runnable from any point (law 1). Run
 * by the dispatch, never from `ops`, which would be the import cycle
 * `purge.ts` describes.
 */
import { and, asc, eq, inArray, lt, lte, or } from "drizzle-orm";

import { dataExports } from "../../../db/schema-core";
import { env, primaryCoreDb, type PrimaryCoreDb } from "../../../env";
import { EXPORT_LINK_TTL_S } from "../../../lib/contracts/data-export";
import { nowSeconds } from "../../../lib/now";
import { deleteKeys } from "../../../lib/sql/r2-delete";
import { captureException } from "../../ops/sentry";
import { exportKeyFor, type ExportQueue } from "../data";
import { purgeNotBegun } from "./purge-not-begun";

type Report = (error: unknown, context: Record<string, string>) => void;

/**
 * Rows each step here takes in one firing, at most.
 */
export const EXPORT_SWEEP_CAP = 50;

/**
 * How long a `pending` export waits before its send counts as lost — past
 * any queue's normal delivery, so the sweep never races a live send.
 */
export const EXPORT_STALL_S = 15 * 60;

/**
 * How long a claim holds: a build (`building`) or an expiry (`expiring`)
 * older than this is taken to have died. A queue consumer is stopped at
 * 15 minutes, so an hour is never a build still running.
 */
export const EXPORT_LEASE_S = 60 * 60;

export interface SweepDeps {
  readonly db: PrimaryCoreDb;
  readonly bucket: Pick<R2Bucket, "delete">;
  /**
  `EXPORTS_QUEUE`: the re-send of an export whose send or message was lost.
  */
  readonly queue: ExportQueue;
  readonly report: Report;
  readonly now: number;
}

function liveSweepDeps(): SweepDeps {
  return {
    db: primaryCoreDb(),
    bucket: env.IMPORTS,
    queue: env.EXPORTS_QUEUE,
    report: captureException,
    now: nowSeconds(),
  };
}

export async function sweepExports(
  anomalies: string[],
  deps: SweepDeps = liveSweepDeps(),
): Promise<void> {
  await expireExports(anomalies, deps);
  await forgetFailures(anomalies, deps);
  await resendStalled(anomalies, deps);
}

/**
Exports that ended without a ZIP to offer: failed, or too large to build.
*/
const FINISHED_UNBUILT = ["failed", "too-large"] as const;

/**
 * A failed or too-large row is forgotten a week after it was asked for; until
 * then the page can say what happened.
 *
 * **A failed export can hold a whole ZIP**: the last build's `put` may have
 * finished before its ready batch failed. So its ZIP goes too, and first: an
 * R2 failure leaves the row for the next firing, and deleting a key already
 * gone is a no-op, so no claim is needed.
 */
async function forgetFailures(
  anomalies: string[],
  deps: SweepDeps,
): Promise<void> {
  const { db, now } = deps;
  const failed = await db
    .select({
      id: dataExports.id,
      userId: dataExports.userId,
      claimId: dataExports.claimId,
    })
    .from(dataExports)
    .where(
      and(
        inArray(dataExports.status, FINISHED_UNBUILT),
        lt(dataExports.requestedAt, now - EXPORT_LINK_TTL_S),
      ),
    )
    .limit(EXPORT_SWEEP_CAP);
  if (failed.length === 0) return;
  // Both statuses are final — nothing moves a row out of them — so the
  // ids read are still unbuilt when their rows go.
  try {
    await deleteKeys(deps.bucket, zipKeysOf(failed));
    await db.delete(dataExports).where(
      inArray(
        dataExports.id,
        failed.map((row) => row.id),
      ),
    );
  } catch (error) {
    deps.report(error, { surface: "account-export-forget" });
    anomalies.push(
      `${String(failed.length)} failed data export(s) could not be deleted and are retried next hour`,
    );
  }
}

/**
 * The ZIP each row's build staged. A row no build claimed staged none,
 * and names no key.
 */
function zipKeysOf(
  rows: readonly Parameters<typeof exportKeyFor>[0][],
): string[] {
  return rows.flatMap((row) => exportKeyFor(row) ?? []);
}

/**
 * Claim the expired, delete each ZIP, then its row. A ZIP that will not
 * delete leaves its row `expiring`, and the next firing past the lease
 * claims it again.
 */
async function expireExports(
  anomalies: string[],
  deps: SweepDeps,
): Promise<void> {
  const { db, now } = deps;
  const expirable = or(
    and(eq(dataExports.status, "ready"), lte(dataExports.expiresAt, now)),
    and(
      eq(dataExports.status, "expiring"),
      lt(dataExports.claimedAt, now - EXPORT_LEASE_S),
    ),
  );
  const oldest = db
    .select({ id: dataExports.id })
    .from(dataExports)
    .where(expirable)
    .orderBy(asc(dataExports.requestedAt))
    .limit(EXPORT_SWEEP_CAP);
  // separate-writes -- a stop between leaves rows `expiring`: the next firing
  // past the lease claims them again, and deletes the ZIP and the row then
  const claimed = await db
    .update(dataExports)
    .set({ status: "expiring", claimedAt: now })
    .where(and(inArray(dataExports.id, oldest), expirable))
    .returning({
      id: dataExports.id,
      userId: dataExports.userId,
      claimId: dataExports.claimId,
    });
  let failed = 0;
  for (const row of claimed) {
    try {
      await deleteKeys(deps.bucket, zipKeysOf([row]));
      await db
        .delete(dataExports)
        .where(
          and(eq(dataExports.id, row.id), eq(dataExports.status, "expiring")),
        );
    } catch (error) {
      failed += 1;
      deps.report(error, {
        surface: "account-export-expire",
        exportId: row.id,
        userId: row.userId,
      });
    }
  }
  if (failed > 0) {
    anomalies.push(
      `${String(failed)} expired data export(s) could not be deleted and are retried next hour`,
    );
  }
}

/**
 * Re-send what a lost send or a lost message stranded: `pending` past the
 * stall window, `building` past the lease (law 8c). A duplicate is safe: only
 * the build holding the row's claim can finish, so it sends no second email.
 * One whose account's purge has begun is left to the purge: no build of it
 * can finish.
 */
async function resendStalled(
  anomalies: string[],
  deps: SweepDeps,
): Promise<void> {
  const { db, now } = deps;
  const neverClaimed = and(
    eq(dataExports.status, "pending"),
    lt(dataExports.requestedAt, now - EXPORT_STALL_S),
  );
  const claimDied = and(
    eq(dataExports.status, "building"),
    lt(dataExports.claimedAt, now - EXPORT_LEASE_S),
  );
  const stalled = await db
    .select({ id: dataExports.id, userId: dataExports.userId })
    .from(dataExports)
    .where(and(or(neverClaimed, claimDied), purgeNotBegun(dataExports.userId)))
    .orderBy(asc(dataExports.requestedAt))
    .limit(EXPORT_SWEEP_CAP);
  if (stalled.length === 0) return;
  for (const row of stalled) {
    try {
      await deps.queue.send({ type: "account_export", exportId: row.id });
    } catch (error) {
      deps.report(error, {
        surface: "account-export-resend",
        exportId: row.id,
        userId: row.userId,
      });
    }
  }
  anomalies.push(
    `${String(stalled.length)} data export(s) stalled and were re-sent`,
  );
}

/**
 * The daily digest's line for each export marked too large to build that
 * the hourly sweep has not yet forgotten, oldest first, at most a firing's
 * cap: a copy to make by hand, named every morning until it is forgotten.
 */
export async function checkTooLargeExports(
  anomalies: string[],
  deps: Pick<SweepDeps, "db"> = liveSweepDeps(),
): Promise<void> {
  const tooLarge = await deps.db
    .select({ userId: dataExports.userId })
    .from(dataExports)
    .where(eq(dataExports.status, "too-large"))
    .orderBy(asc(dataExports.claimedAt))
    .limit(EXPORT_SWEEP_CAP);
  for (const row of tooLarge) {
    anomalies.push(
      `A data export was too large to build for runner ${row.userId}: make it by hand`,
    );
  }
}
