/**
 * Messages on the dialed-imports queue (and its DLQ). Queue bodies are a
 * trust boundary: consumers parse with these schemas, never cast.
 */
import { z } from "zod";

import { newUlid, rowIdSchema } from "../../lib/ids";
import { LAST_SECOND, textUpTo } from "../../lib/sized";

/**
One job on this queue. A new variant is additive, never a reshape of an
old one (law 9).
*/
function jobSchema<Type extends string, Shape extends z.ZodRawShape>(
  type: Type,
  shape: Shape,
) {
  return z.object({ type: z.literal(type), ...shape });
}

/**
 * The longest a provider's id is as text: `String()` of any number is at
 * most 24 characters, so every id an earlier deploy put in a message
 * reads (law 9). An aspect is one of Strava's three words.
 */
const PROVIDER_ID_TEXT_MAX = 32;
const ASPECT_TYPE_MAX = 16;

/**
 * Strava reminder (D-33): the recipient and a dedupe subject only, never an
 * activity attribute. It carries the athlete id, not a userId, so the
 * webhook answers without a database read; the consumer resolves the user.
 */
const reminderJobSchema = jobSchema("strava_reminder", {
  athleteId: textUpTo(PROVIDER_ID_TEXT_MAX).min(1),
  objectId: textUpTo(PROVIDER_ID_TEXT_MAX).min(1),
  aspectType: textUpTo(ASPECT_TYPE_MAX).min(1),
  eventTime: z.number().int().lte(LAST_SECOND),
});

export const importsQueueMessageSchema = z.discriminatedUnion("type", [
  // A run file uploaded through the import flow (102 §4). `claimId` names
  // this message among the several that can carry one import (the upload's,
  // the daily sweep's, the Desk's Retry): the consumer writes it to the row
  // it claims, and a redelivery takes back only a row that carries its own
  // (#841). Optional (law 9): a message sent before messages carried one
  // still parses, and its claim is the absence of one.
  jobSchema("import", {
    importId: rowIdSchema,
    claimId: rowIdSchema.optional(),
  }),

  reminderJobSchema,

  // Carries only the outbox row's id: the refresh token stays in
  // `strava_revocations`, never in a message. A lost or duplicated message
  // costs nothing: the consumer deletes the row on success, and the daily
  // digest re-dispatches any still there.
  jobSchema("strava_revoke", {
    revocationId: rowIdSchema,
  }),

  // A runner revoked dialed.run on Strava's side (STR-3). The athlete id,
  // so the webhook answers without a database read; the event time keys the
  // notification, so a redelivery writes nothing twice.
  jobSchema("strava_deauthorize", {
    athleteId: textUpTo(PROVIDER_ID_TEXT_MAX).min(1),
    eventTime: z.number().int().lte(LAST_SECOND),
  }),
]);

type ImportsQueueMessage = z.infer<typeof importsQueueMessageSchema>;
export type ImportJob = Extract<ImportsQueueMessage, { type: "import" }>;
export type ReminderJob = Extract<
  ImportsQueueMessage,
  { type: "strava_reminder" }
>;
export type RevokeJob = Extract<ImportsQueueMessage, { type: "strava_revoke" }>;
export type DeauthorizeJob = Extract<
  ImportsQueueMessage,
  { type: "strava_deauthorize" }
>;

/**
 * The `import` message for one send. Every sender builds its message here,
 * so each send has its own `claimId`, and only a redelivery repeats one.
 */
export function importJob(
  importId: string,
): ImportJob & { readonly claimId: string } {
  return { type: "import", importId, claimId: newUlid() };
}

/**
 * A dead-lettered reminder's key on the Desk's Gave up: the job itself, in a
 * fixed field order, because no other row records it and Retry sends it
 * again. A query string, not JSON, because reading one back cannot throw.
 */
export function reminderSubject(job: ReminderJob): string {
  return new URLSearchParams({
    athleteId: job.athleteId,
    objectId: job.objectId,
    aspectType: job.aspectType,
    eventTime: String(job.eventTime),
  }).toString();
}

/**
 * What every reminder subject for one athlete starts with (R-142): the
 * first field `reminderSubject` writes, and the separator after it, so
 * athlete 12's prefix is not athlete 123's. Built by the same encoder as
 * the subject, never restated.
 */
export function reminderSubjectPrefix(athleteId: string): string {
  return `${new URLSearchParams({ athleteId }).toString()}&`;
}

/**
 * The reminder a Gave up row keys, read back through the queue's own
 * schema — the row is stored data, parsed, never trusted — or nothing for
 * a key that is not one.
 */
export function reminderFromSubject(subject: string): ReminderJob | undefined {
  const fields = new URLSearchParams(subject);
  return reminderJobSchema.safeParse({
    type: "strava_reminder",
    athleteId: fields.get("athleteId"),
    objectId: fields.get("objectId"),
    aspectType: fields.get("aspectType"),
    eventTime: Number(fields.get("eventTime")),
  }).data;
}
