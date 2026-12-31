/**
 * Pairs a Strava reminder with the imported run it is about.
 *
 * **On when the run landed, not when it started.** The start time lives in
 * the activity, which we never fetch (D-33, API Policy §5.3). A watch syncs
 * after the run ends, so the two match when the reminder landed within
 * twelve hours after the imported run ended.
 *
 * **One import clears one reminder.** The pairing is recorded on the run
 * (`runs.reminder_matched_at`), so a morning run uploaded at 10:00 cannot
 * swallow the evening run's reminder at 18:00. It works both ways: an import
 * marks the oldest unread reminder in its window read, and a reminder that
 * lands after its import is not written.
 */
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";

import { notifications, runs } from "../../../db/schema-core";
import type { CoreDb } from "../core-db";

export const REMINDER_MATCH_WINDOW_S = 12 * 60 * 60;

function oldestUnreadReminder(
  db: CoreDb,
  userId: string,
  runEndedAt: number,
  column: typeof notifications.id | typeof notifications.createdAt,
) {
  return db
    .select({ value: column })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.kind, "strava_reminder"),
        eq(notifications.read, false),
        gte(notifications.createdAt, runEndedAt),
        lte(notifications.createdAt, runEndedAt + REMINDER_MATCH_WINDOW_S),
      ),
    )
    .orderBy(asc(notifications.createdAt), asc(notifications.id))
    .limit(1);
}

/**
 * The two statements that pair a newly imported run with the reminder it
 * answers, for the import's own batch.
 *
 * In this order on purpose: both select the same oldest unread reminder, and
 * the second marks it read. With none in the window the run is left unpaired
 * (the subquery is NULL) and nothing is marked.
 */
export function pairWithReminder(
  db: CoreDb,
  userId: string,
  runId: string,
  runEndedAt: number,
) {
  return {
    pairRun: db
      .update(runs)
      .set({
        reminderMatchedAt: sql`(${oldestUnreadReminder(db, userId, runEndedAt, notifications.createdAt)})`,
      })
      .where(eq(runs.id, runId)),
    // batch-unguarded -- a run with no unread reminder in its window marks none
    // read, and the pairing before it read the same nothing
    markRead: db
      .update(notifications)
      .set({ read: true })
      .where(
        inArray(
          notifications.id,
          oldestUnreadReminder(db, userId, runEndedAt, notifications.id),
        ),
      ),
  };
}

/**
 * How long before the window a matching run may have started. A stored run
 * may be up to a year long (`RUN_SECONDS_MAX`), so this is what keeps the
 * read below on a short stretch of `runs_user_started`: a run longer than
 * two days is not one a reminder is about.
 */
const MAX_RUN_S = 48 * 60 * 60;

/**
 * The runs a reminder can be about: a file the runner uploaded, or an
 * activity read from Garmin (#1262).
 */
const UPLOADED_SOURCES = ["file", "garmin"] as const;

/**
 * The unpaired imports a reminder landing at `landedAt` could be about. A
 * condition on `runs`, so a statement can ask it as it runs (#1372).
 */
export function unpairedUploadsWhere(userId: string, landedAt: number) {
  const earliestEnd = landedAt - REMINDER_MATCH_WINDOW_S;
  const ended = sql`${runs.startedAt} + ${runs.durationS}`;
  return and(
    eq(runs.userId, userId),
    inArray(runs.source, UPLOADED_SOURCES),
    isNull(runs.reminderMatchedAt),
    lte(runs.startedAt, landedAt),
    gte(runs.startedAt, earliestEnd - MAX_RUN_S),
    gte(ended, earliestEnd),
    lte(ended, landedAt),
  );
}

export async function unpairedUploadFor(
  db: CoreDb,
  userId: string,
  landedAt: number,
): Promise<string | undefined> {
  const [oldest] = await db
    .select({ id: runs.id })
    .from(runs)
    .where(unpairedUploadsWhere(userId, landedAt))
    .orderBy(asc(runs.startedAt))
    .limit(1);
  return oldest?.id;
}

/**
 * Pair an imported run with a reminder that arrived after it — the statement,
 * for the reminder's claim batch. `pairedAt` is our own clock. Guarded on
 * the run still being unpaired, so two reminders racing for one run pair
 * it once.
 */
export function pairRunWith(db: CoreDb, runId: string, pairedAt: number) {
  return db
    .update(runs)
    .set({ reminderMatchedAt: pairedAt })
    .where(and(eq(runs.id, runId), isNull(runs.reminderMatchedAt)));
}
