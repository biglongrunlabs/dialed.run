/**
 * A runner revoking dialed.run on Strava's own side (STR-3).
 *
 * Strava's API Policy §7.4 requires a revoked grant's data to be deleted
 * "within thirty (30) days". What we hold is the connection row, and this
 * deletes it as soon as the event is consumed.
 *
 * **It also owes Strava a revoke, in case the event is forged.** All that
 * vouches for an event is the callback key and the subscription id
 * (./webhook.ts). Deleting the row alone would leave a live grant with
 * nothing here able to revoke it, so the same batch writes a
 * `strava_revocations` row, which the daily digest drains. For a genuine
 * event the revoke is a no-op: `/oauth/revoke` answers 200 "whether or not
 * the token was found".
 */
import type { PrimaryCoreDb } from "../../../env";
import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { gaveUpClearPrefix } from "../../ops/gave-up";
import { stravaConnections, stravaRevocations } from "../../../db/schema-core";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { firstRowWhere } from "../../../lib/sql/keyed-read";
import { newUlid } from "../../../lib/ids";
import { nowSeconds } from "../../../lib/now";
import { STRAVA_DISCONNECTED_LINE } from "../../../lib/contracts/email";
import { emailDebt } from "../../email";
import { Uncounted } from "../../ops/limits";
import type { OwableMessage } from "../../ops/outbox";
import { notificationInsert } from "../../notifications";
import type { CoreDb } from "../core-db";
import { reminderSubjectPrefix } from "../queue-messages";

/**
 * What the notification says when a deauthorization arrives. It says
 * "Strava says", not "you disconnected", since this app cannot tell a runner
 * who disconnected on Strava from an event someone else sent.
 */
export const STRAVA_REVOKED_BODY = STRAVA_DISCONNECTED_LINE;

/**
 * The "Strava disconnected" email, for both ways of disconnecting: this
 * event, and the runner's own (`disconnectStravaAndTell`). Keyed by runner
 * and moment, so a repeat owes the same outbox row. Uncounted: it is owed
 * only in the batch of the connection's guarded delete, which lands once.
 */
export function disconnectedEmail(userId: string, at: number): OwableMessage {
  return emailDebt(
    new Uncounted("claimed"),
    { to: { userId }, template: { kind: "strava_disconnected" } },
    { dedupeKey: `strava_disconnected:${userId}:${String(at)}` },
  );
}

/**
 * An outbox row owed, as a statement for the caller's batch: ops'
 * `oweInCore`, handed in by the queue entry and the server functions.
 * `notBefore` (epoch seconds) holds the row back to a date, as a failed
 * import's file is.
 */
export type Owe = (
  message: OwableMessage,
  notBefore?: number,
) => BatchItem<"sqlite">;

/**
 * Delete the connection for this athlete, owe Strava the revoke, and tell
 * its runner in the app and by email. An athlete nobody here has connected
 * is ignored.
 *
 * **Only a grant the event can be about.** An event older than the
 * connection is about an earlier grant, redelivered after the runner
 * reconnected, and must not delete the new one. A row with no
 * `connected_at` predates the column, and an event may delete it.
 *
 * **Idempotent** (law 1). A redelivery finds no connection and stops; of two
 * racing past that read, the second's guarded delete misses and its batch
 * writes nothing.
 *
 * One batch: the notification is the runner's only record that reminders
 * stopped, and the revocation the only record that Strava is owed a call.
 */
export async function deauthorizeAthlete(
  db: PrimaryCoreDb,
  athleteId: string,
  eventTime: number,
  owe: Owe,
): Promise<void> {
  const { connectedAt } = stravaConnections;
  const aboutThisGrant = sql`${eq(stravaConnections.athleteId, athleteId)} and (${connectedAt} is null or ${connectedAt} <= ${eventTime})`;
  const connection = await firstRowWhere(db, stravaConnections, aboutThisGrant);
  if (connection === undefined) return;

  // Keyed by the event, as the notification is, so a redelivery owes the
  // same row.
  const told = disconnectedEmail(connection.userId, eventTime);
  // The revocation is of the row the delete removes, read as the batch
  // runs, and the delete is guarded (#1094): a runner who reconnected
  // since the read has a connection this event is not about, so the
  // delete misses and nothing else lands, neither the "disconnected"
  // notice nor a revocation of a token Strava may have handed back again.
  await runGuarded(db, [
    ...disconnectionWrites(
      db,
      {
        athleteId,
        revocationId: newUlid(),
        at: nowSeconds(),
        which: aboutThisGrant,
      },
      "deauthorized-grant",
    ),
    notificationInsert(db, {
      userId: connection.userId,
      kind: "strava_broken",
      subjectId: String(eventTime),
      body: STRAVA_REVOKED_BODY,
    }),
    owe(told),
  ]);
}

/**
 * A disconnect's writes, for one batch (law 8c): the athlete's
 * dead-lettered reminders on the Desk, which hold their Strava ids
 * (R-142) and go with the grant, then `revocationAndRemoval`. The
 * reminders are cleared only while a connection `which` picks is still
 * this athlete's when the batch runs: unheld, the connection may have
 * gone since the read, and the athlete may be another runner's by then
 * (#1497).
 */
export function disconnectionWrites(
  db: CoreDb,
  grant: Readonly<{
    athleteId: string;
    revocationId: string;
    at: number;
    which: SQL;
  }>,
  held?: string,
): [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] {
  const stillTheirs = sql`exists (select 1 from ${stravaConnections} where ${grant.which} and ${eq(stravaConnections.athleteId, grant.athleteId)})`;
  return [
    gaveUpClearPrefix(
      db,
      "reminder",
      reminderSubjectPrefix(grant.athleteId),
      stillTheirs,
    ),
    ...revocationAndRemoval(db, grant, held),
  ];
}

/**
 * The revocation of the grant in each connection row `which` picks
 * (`revocationOf`), then the delete of those rows, in that order, so what
 * is revoked is exactly what is deleted.
 *
 * `held` names the guard a runner's own press runs under (#1408): a
 * delete that finds no row misses, and `runGuarded` rolls the batch back.
 * Unheld, for an age closure (#1497): a connection gone in between is no
 * grant to revoke, and must not refuse the closure it rides in.
 */
export function revocationAndRemoval(
  db: CoreDb,
  grant: Readonly<{ revocationId: string; at: number; which: SQL }>,
  held?: string,
): [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] {
  // batch-unguarded -- guarded when held; unheld it rides an age closure,
  // where no connection left is no grant to revoke
  const removal = db.delete(stravaConnections).where(grant.which);
  return [
    revocationOf(db, grant.revocationId, grant.at, grant.which),
    ...(held === undefined ? [removal] : guarded(db, removal, held)),
  ];
}

/**
 * A revocation of the grant in each connection row `which` picks, when
 * the statement runs: `INSERT … SELECT` from the row itself, placed ahead
 * of the write that deletes or replaces it in the same batch, so what is
 * revoked is exactly what that write removes. Nothing, when no row
 * matches.
 */
export function revocationOf(
  db: CoreDb,
  id: string,
  createdAt: number,
  which: SQL,
) {
  // In the table's column order, which is the order drizzle names them in.
  const revoked = db
    .select({
      id: sql<string>`${id}`.as(stravaRevocations.id.name),
      createdAt: sql<number>`${createdAt}`.as(stravaRevocations.createdAt.name),
      refreshToken: stravaConnections.refreshToken,
      claimedAt: sql<null>`null`.as(stravaRevocations.claimedAt.name),
    })
    .from(stravaConnections)
    .where(which);
  // batch-unguarded -- it revokes nothing exactly when no connection row
  // matches `which`, and then there is no grant to revoke
  return db.insert(stravaRevocations).select(revoked);
}
