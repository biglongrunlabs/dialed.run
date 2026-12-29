/**
 * Every writer of `processed_webhook_events`, run in every gap of every
 * other (#1595, design 502).
 */
import { vi } from "vitest";

import {
  imports,
  notifications,
  processedWebhookEvents,
  reminderEmailDays,
  runs,
  stravaConnections,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import { newUlid } from "../../src/lib/ids";
import { handleImportsBatch } from "../../src/modules/runs/consumer";
import { pruneStravaIds } from "../../src/modules/runs/strava/prune";
import {
  batchOf,
  fakeMessage,
  inUtc,
  oweImportFileDeleteInCore,
  oweInCore,
  unlogged,
  weatherLater,
} from "../queue-fakes";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  emailsToSend,
  leftIn,
  NOW,
  onlyRunner,
  rethrow,
} from "./world";

const EVENT_CLAIM = "runs/consumer.ts eventClaim";
const REMINDER_CLAIM = "runs/consumer.ts reminderClaim";
const WEEK_S = 7 * 24 * 60 * 60;

interface World {
  readonly names: Readonly<Record<string, string>>;
}

/**
Strava's word of one new run, as the queue delivers it.
*/
async function deliver(objectId: string, eventTime: number): Promise<void> {
  const job = {
    type: "strava_reminder",
    athleteId: "athlete one",
    objectId,
    aspectType: "create",
    eventTime,
  };
  await handleImportsBatch(
    batchOf("dialed-imports", [fakeMessage(objectId, job)]),
    {
      db,
      importBucket: env.IMPORTS,
      captureException: rethrow,
      attachObservation: weatherLater,
      owe: oweInCore,
      runnerTimeZone: inUtc,
      oweFileDelete: oweImportFileDeleteInCore,
      logParse: unlogged,
    },
  );
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "a reminder for a run",
    sites: [EVENT_CLAIM, REMINDER_CLAIM],
    prepare: () => Promise.resolve(() => deliver("run one", EARLIER)),
  },
  {
    name: "a reminder for another run",
    sites: [EVENT_CLAIM, REMINDER_CLAIM],
    prepare: () => Promise.resolve(() => deliver("run two", EARLIER + 60)),
  },
  {
    name: "a reminder that comes a week late",
    sites: [EVENT_CLAIM, REMINDER_CLAIM],
    prepare: () =>
      Promise.resolve(() => deliver("run three", NOW - WEEK_S - 60)),
  },
  {
    name: "the daily prune",
    sites: ["runs/strava/prune.ts pruneStravaIds"],
    prepare: () => Promise.resolve(() => pruneStravaIds(db)),
  },
];

type Start = "no one connected" | "connected" | "connected, a file uploaded";

const STARTS: readonly Start[] = [
  "no one connected",
  "connected",
  "connected, a file uploaded",
];

async function seed(start: Start): Promise<World> {
  const { userId } = await onlyRunner([
    processedWebhookEvents,
    reminderEmailDays,
    imports,
    runs,
  ]);
  await db.insert(processedWebhookEvents).values({
    objectId: "an old run",
    aspectType: "create",
    eventTime: NOW - WEEK_S - 3600,
  });
  const names: Record<string, string> = { RUNNER: userId };
  if (start !== "no one connected") {
    await db.insert(stravaConnections).values({
      userId,
      athleteId: "athlete one",
      refreshToken: "of athlete one",
      connectedAt: EARLIER,
    });
  }
  if (start === "connected, a file uploaded") {
    const runId = newUlid();
    const importId = newUlid();
    await db.batch([
      db.insert(runs).values({
        id: runId,
        userId,
        source: "file",
        startedAt: EARLIER - 1800,
        durationS: 1800,
        distanceM: 5000,
        title: "Parkrun",
      }),
      db.insert(imports).values({
        id: importId,
        userId,
        r2Key: "imports/one.gpx",
        status: "done",
        runId,
        createdAt: EARLIER,
      }),
    ]);
    names.UPLOADED = runId;
    names.IMPORT = importId;
  }
  vi.setSystemTime(NOW * 1000);
  return { names };
}

describeWriters("processedWebhookEvents", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ names }) =>
    [
      await leftIn(
        [
          processedWebhookEvents,
          notifications,
          reminderEmailDays,
          runs,
          imports,
        ],
        names,
      ),
      JSON.stringify(await emailsToSend()),
    ].join("\n--\n"),
  rows: () => db.select().from(processedWebhookEvents),
});
