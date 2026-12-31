/**
 * Strava's cache rule, applied to the only Strava data we keep (STR-10).
 *
 * API Policy §6.2: "You may not retain Strava Data in your cache for longer
 * than seven (7) days." No activity is stored, but three places hold an
 * activity **id**: the webhook dedupe table, a reminder's `subject_id`, and
 * a dead-lettered reminder's Gave up row.
 *
 * **Deduping survives it.** Strava retries a push for "up to a total of
 * three attempts" (developers.strava.com/docs/webhooks), within minutes, so
 * a key a week old has no redelivery left to stop.
 *
 * Runs from the daily digest (`modules/dispatch/scheduled.ts`), and is
 * re-runnable (law 1).
 */
import { and, eq, isNotNull, lt } from "drizzle-orm";

import { gaveUpClearBefore } from "../../ops/gave-up";
import {
  notifications,
  processedWebhookEvents,
  reminderEmailDays,
} from "../../../db/schema-core";
import { nowSeconds } from "../../../lib/now";
import { orSqlNull } from "../../../lib/sql/sql-null";
import type { CoreDb } from "../core-db";

const SEVEN_DAYS_S = 7 * 24 * 60 * 60;

/**
 * Delete the week-old dedupe keys, dead-lettered reminders and emailed-day
 * records, and forget which activity each week-old reminder was for. The
 * reminder itself stays: it is the runner's own notification and carries no
 * Strava data but its subject.
 *
 * One batch because it is one policy: a failure leaves all of it for
 * tomorrow. Every filter is index-backed, so it never scans a whole table;
 * `test/runs/strava-prune.test.ts` holds the query plans.
 */
export async function pruneStravaIds(db: CoreDb): Promise<void> {
  const cutoff = nowSeconds() - SEVEN_DAYS_S;
  const agedReminder = and(
    eq(notifications.kind, "strava_reminder"),
    isNotNull(notifications.subjectId),
    lt(notifications.createdAt, cutoff),
  );
  await db.batch([
    // batch-unguarded -- a sweep: no event a week old is nothing to delete, and
    // the statements here are independent, one policy in one batch
    db
      .delete(processedWebhookEvents)
      .where(lt(processedWebhookEvents.eventTime, cutoff)),
    // batch-unguarded -- a sweep: no reminder a week old still holds a subject
    // on most days, and nothing else here reads it
    db
      .update(notifications)
      .set({ subjectId: orSqlNull(undefined) })
      .where(agedReminder),
    // A dead-lettered reminder's Gave up row names the activity in its
    // subject, so it goes a week after it was first written. The Desk has
    // listed it, and the digest counted it, every day of that week (law 6).
    gaveUpClearBefore(db, "reminder", cutoff),
    // The days a reminder email went (design 140): nothing reads past
    // yesterday, so a week-old one is only a record of a runner's runs.
    // batch-unguarded -- a sweep: no day's record a week old is nothing to
    // delete, and nothing else here reads it
    db
      .delete(reminderEmailDays)
      .where(lt(reminderEmailDays.coveredUntil, cutoff)),
  ]);
}
