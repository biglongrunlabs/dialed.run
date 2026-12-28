/**
 * Strava reminder webhook (D-14, D-33). The handshake and every event body
 * are trust boundaries, parsed before use. Compliance rule: no activity data
 * is ever read, stored or queued, only the athlete id and the dedupe key.
 */
import { timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { nowSeconds } from "../../../lib/now";
import { LAST_SECOND, PROVIDER_ID_MAX } from "../../../lib/sized";
import type { DeauthorizeJob, ReminderJob } from "../queue-messages";

export interface ReminderQueueProducer {
  send(message: ReminderJob | DeauthorizeJob): Promise<unknown>;
}

const deauthorizedSchema = z.union([z.literal("false"), z.literal(false)]);

// Each id is a whole, positive number no larger than a number holds
// exactly, so the text queued for it is the id Strava sent and names one
// athlete or activity.
const webhookEventSchema = z.object({
  object_type: z.enum(["activity", "athlete"]),
  object_id: z.number().int().positive().lte(PROVIDER_ID_MAX),
  aspect_type: z.enum(["create", "update", "delete"]),
  owner_id: z.number().int().positive().lte(PROVIDER_ID_MAX),
  subscription_id: z.number().lte(PROVIDER_ID_MAX),
  // Whole seconds, as the queue's job schema and the dedupe table take it.
  event_time: z.number().int().lte(LAST_SECOND),
  // Only `authorized` is read, and only from an athlete event (STR-3).
  // Strava's docs write it as the string "false" and their example as the
  // boolean, so both are accepted. For an activity event `updates` holds
  // the title, type and privacy — activity data — and a zod object strips
  // every key it does not name, so none of that survives the parse.
  updates: z.object({ authorized: deauthorizedSchema.optional() }).optional(),
});

type WebhookEvent = z.infer<typeof webhookEventSchema>;

const subscriptionSchema = z.object({
  subscription_id: z.number().lte(PROVIDER_ID_MAX),
});

/**
 * A runner revoking dialed.run from Strava's side: an athlete event whose
 * `updates.authorized` is false. Strava's API Policy §7.4 gives us thirty
 * days to delete what we hold; the consumer does it at once.
 */
function isDeauthorization(event: WebhookEvent): boolean {
  return (
    event.object_type === "athlete" && event.updates?.authorized !== undefined
  );
}

/**
 * How far ahead of our clock an event's `event_time` may be. Strava stamps
 * an event when it happens, so anything later than this is not one of its
 * events, and a stored time beyond the prune's cutoff would never age out
 * (`prune.ts`). A day leaves room for any clock skew.
 */
export const MAX_EVENT_AHEAD_SECONDS = 86_400;

/**
 * SA-M6: the webhook answers only at `/api/strava/<key>`, where the key is
 * `STRAVA_WEBHOOK_PATH_SECRET` and the subscription was registered with
 * that URL. Unset or blank accepts nothing, as an unset verify token
 * refuses the handshake. Compared in constant time; a different length is
 * refused before the comparison, which tells a caller only the length.
 */
export function isStravaCallbackKey(
  presented: string,
  expected: string | undefined,
): boolean {
  if (expected === undefined || expected === "") return false;
  const encoder = new TextEncoder();
  const theirs = encoder.encode(presented);
  const ours = encoder.encode(expected);
  return theirs.byteLength === ours.byteLength && timingSafeEqual(theirs, ours);
}

/**
GET subscription validation: Strava requires the exact `hub.challenge`
echoed back once `hub.mode` and `hub.verify_token` check out. Undefined for
anything else.
*/
export function verifyStravaChallenge(
  searchParams: URLSearchParams,
  verifyToken: string | undefined,
): { challenge: string } | undefined {
  // Unconfigured or blank, in one check: `searchParams.get` returns a
  // string or null and can never equal undefined, so an explicit
  // `=== undefined` arm would be unreachable — but it can equal "", which
  // would make a blank deployment secret match every caller.
  if (
    !verifyToken ||
    searchParams.get("hub.mode") !== "subscribe" ||
    searchParams.get("hub.verify_token") !== verifyToken
  )
    return undefined;
  const challenge = searchParams.get("hub.challenge");
  return challenge === null || challenge === "" ? undefined : { challenge };
}

/**
POST event handler. A payload it cannot use is dropped, never thrown: Strava
disables a webhook that does not get a fast 200. A failed queue send does
throw.

**Only our own subscription's events are accepted** (STR-4, SA-M6), a second
check behind the callback key. With no `STRAVA_SUBSCRIPTION_ID` it accepts
nothing: fail closed.
*/
export async function handleStravaWebhookEvent(
  queue: ReminderQueueProducer,
  captureException: (error: unknown, context: Record<string, string>) => void,
  body: unknown,
  subscriptionId: string | undefined,
  now: number = nowSeconds(),
): Promise<void> {
  // Ours first, and silently. A body that does not name our subscription is
  // someone else's noise, so neither it nor its failure to parse is reported
  // or queued.
  const claimed = subscriptionSchema.safeParse(body);
  if (
    !claimed.success ||
    String(claimed.data.subscription_id) !== subscriptionId
  ) {
    return;
  }
  // Only an event that claims to be ours is worth a report when it will
  // not parse: that is Strava changing its payload, which a human must see.
  const parsed = webhookEventSchema.safeParse(body);
  if (!parsed.success) {
    captureException(new Error("invalid strava webhook payload"), {
      surface: "strava-webhook",
    });
    return;
  }
  const event = parsed.data;
  if (event.event_time > now + MAX_EVENT_AHEAD_SECONDS) return;

  if (isDeauthorization(event)) {
    await queue.send({
      type: "strava_deauthorize",
      athleteId: String(event.owner_id),
      eventTime: event.event_time,
    });
    return;
  }
  if (event.object_type !== "activity" || event.aspect_type !== "create") {
    return; // only a new activity is a "log your kit?" moment
  }

  // Enqueue and return: Strava disables a subscription that does not answer
  // promptly, so the connection lookup and the dedupe are the consumer's.
  // Only the ids and the event's own fields travel, never activity data
  // (D-33).
  await queue.send({
    type: "strava_reminder",
    athleteId: String(event.owner_id),
    objectId: String(event.object_id),
    aspectType: event.aspect_type,
    eventTime: event.event_time,
  });
}

const notFound = (): Response => new Response("Not found", { status: 404 });

export function stravaHandshakeResponse(
  presentedKey: string,
  expectedKey: string | undefined,
  searchParams: URLSearchParams,
  verifyToken: string | undefined,
): Response {
  if (!isStravaCallbackKey(presentedKey, expectedKey)) return notFound();
  const result = verifyStravaChallenge(searchParams, verifyToken);
  return result === undefined
    ? new Response("Forbidden", { status: 403 })
    : Response.json({ "hub.challenge": result.challenge });
}

/**
 * An event delivery at `/api/strava/<key>`. Any other key is a 404 before
 * the body is read. At the key every body gets a 200, because Strava
 * disables a subscription that does not get one promptly; only a failed
 * queue send throws. Only the key's holder can post here, so a body that is
 * not JSON is worth a report: it is Strava changing its payload.
 */
export async function stravaDeliveryResponse(
  presentedKey: string,
  expectedKey: string | undefined,
  request: Request,
  queue: ReminderQueueProducer,
  captureException: (error: unknown, context: Record<string, string>) => void,
  subscriptionId: string | undefined,
): Promise<Response> {
  if (!isStravaCallbackKey(presentedKey, expectedKey)) return notFound();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    captureException(new Error("strava webhook body is not JSON"), {
      surface: "strava-webhook",
    });
    return new Response();
  }
  await handleStravaWebhookEvent(queue, captureException, body, subscriptionId);
  // An empty 200, Response's default.
  return new Response();
}
