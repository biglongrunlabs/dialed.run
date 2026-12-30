/**
 * Every function that writes `imports`, run in every gap of every other
 * (#1595, design 502).
 */
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { user } from "../../src/db/schema-auth";
import {
  gaveUp,
  imports,
  notifications,
  outbox,
  runConditions,
  runs,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import { importFileKeyFor } from "../../src/lib/import-file-key";
import { newUlid } from "../../src/lib/ids";
import { deleteRuns } from "../../src/modules/feed/entries/retract";
import {
  handleImportsBatch,
  handleImportsDlqBatch,
  type ConsumerDeps,
} from "../../src/modules/runs/consumer";
import { startFileUpload } from "../../src/modules/runs/imports/imports";
import { importGarminActivity } from "../../src/modules/runs/garmin/service";
import {
  importJob,
  type ImportJob,
} from "../../src/modules/runs/queue-messages";
import { retryFailedImport } from "../../src/modules/runs/writes";
import { gaveUpClear } from "../../src/modules/ops/gave-up/gave-up";
import { makeRun } from "../feed/helpers";
import { noPurge } from "../purge-spy";
import {
  batchOf,
  fakeMessage,
  inUtc,
  oweImportFileDeleteInCore,
  oweInCore,
  unlogged,
  weatherLater,
} from "../queue-fakes";
import { fitFile } from "../runs/fit-file";
import { urlOf } from "../runs/request-url";
import { zipOf } from "../runs/zip-file";
import gpx from "../runs/fixtures/valid.gpx?raw";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  gatesOf,
  leftIn,
  named,
  NOW,
  onlyRunner,
  purge,
  request,
  rethrow,
} from "./world";

const CONSUMER = "runs/consumer.ts";
const INTAKE = "runs/imports/imports.ts";
const GOES_WITH_RUNS = "feed/entries/retract.ts runStatements";
const ACTIVITY = "12345";

interface World {
  readonly sessionId: string;
  readonly runId: string;
  readonly importId: string;
  readonly names: Readonly<Record<string, string>>;
}

/**
Nothing here runs a job: a delivery is a writer of its own.
*/
const queue = { send: () => Promise.resolve() };

const deps: ConsumerDeps = {
  db,
  importBucket: env.IMPORTS,
  captureException: (error) => {
    // A message can outlive its import, and says so.
    if (!String(error).includes("import row missing")) throw error;
  },
  attachObservation: weatherLater,
  owe: oweInCore,
  runnerTimeZone: inUtc,
  oweFileDelete: oweImportFileDeleteInCore,
  logParse: unlogged,
};

function reported(): void {
  // What gives up says so; what it leaves is what is asked about here.
}

/**
A file of the runner's, as the app stores one.
*/
function fileOf(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer;
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the runner uploads a file",
    sites: [`${INTAKE} insertedImport`],
    prepare: ({ sessionId }) => {
      const idempotencyKey = newUlid();
      return Promise.resolve(async () =>
        startFileUpload(
          db,
          env.IMPORTS,
          queue,
          {
            userId: await gatesOf(sessionId).requireUserId(),
            filename: "run.gpx",
            bytes: fileOf(gpx),
            idempotencyKey,
          },
          rethrow,
        ),
      );
    },
  },
  {
    name: "the runner fetches the activity again",
    sites: [`${INTAKE} insertedImport`, `${INTAKE} releasedActivity`],
    prepare: ({ sessionId }) => {
      const idempotencyKey = newUlid();
      return Promise.resolve(async () => {
        const userId = await gatesOf(sessionId).requireUserId();
        return importGarminActivity(
          {
            db,
            config: {
              apiKey: "key",
              ownerUserId: userId,
              origin: "https://garmin.test",
            },
            report: rethrow,
            fetchImpl: garmin,
            importBucket: env.IMPORTS,
            queue,
          },
          userId,
          { activityId: ACTIVITY, idempotencyKey },
        );
      });
    },
  },
  {
    name: "the job reads the file",
    sites: [`${CONSUMER} didClaimImport`, `${CONSUMER} didSettle`],
    prepare: ({ importId }) => {
      const job = importJob(importId);
      return Promise.resolve(() => delivered(job, deps));
    },
  },
  {
    name: "the job reads the file at its second try",
    sites: [`${CONSUMER} didClaimImport`, `${CONSUMER} withPendingOnThrow`],
    prepare: ({ importId }) => {
      const job = importJob(importId);
      return Promise.resolve(async () => {
        await delivered(job, {
          ...deps,
          captureException: reported,
          importBucket: {
            get: () => Promise.reject(new Error("the bucket is down")),
          },
        });
        await delivered(job, deps, 2);
      });
    },
  },
  {
    name: "a message for it is given up on",
    sites: [`${CONSUMER} failImportWrites`],
    prepare: ({ importId }) => {
      const message = fakeMessage(newUlid(), importJob(importId));
      const letter = batchOf("dialed-imports-dlq", [message]);
      const held = { ...deps, captureException: reported };
      return Promise.resolve(() => handleImportsDlqBatch(letter, held, 3));
    },
  },
  {
    name: "the Desk retries it",
    sites: ["runs/writes/writes.ts retryFailedImport"],
    prepare: ({ importId }) =>
      Promise.resolve(() =>
        retryFailedImport(db, importId, {
          settle: () => gaveUpClear(db, "import", importId),
          queue,
          importFileExists: async (key) =>
            (await env.IMPORTS.head(key)) !== null,
          report: rethrow,
        }),
      ),
  },
  {
    name: "the runner deletes the run",
    sites: [GOES_WITH_RUNS],
    prepare: ({ sessionId, runId }) =>
      Promise.resolve(async () =>
        deleteRuns(
          db,
          await gatesOf(sessionId).requireUserId(),
          [runId],
          rethrow,
          noPurge,
        ),
      ),
  },
  {
    name: "the purge",
    sites: [GOES_WITH_RUNS, "account/purge/purge.ts deleteCloset"],
    prepare: () => Promise.resolve(purge),
  },
];

/**
 * One delivery of `job`. An import can have several messages out at once
 * (the upload's, the daily sweep's, the Desk's), so each writer here that
 * is a message has one of its own.
 */
function delivered(
  job: ImportJob,
  held: ConsumerDeps,
  attempts = 1,
): Promise<void> {
  const message = { ...fakeMessage(newUlid(), job), attempts };
  return handleImportsBatch(batchOf("dialed-imports", [message]), held);
}

/**
What Garmin answers: a token, then the activity's file, zipped.
*/
const garmin: typeof fetch = async (input) =>
  new Response(
    urlOf(input).pathname.startsWith("/personalapitoken-service")
      ? "aaa.bbb.ccc"
      : await zipOf(fitFile()),
  );

type Start =
  | "waiting"
  | "waiting, and leaving"
  | "failed"
  | "failed, and leaving"
  | "done";

const STARTS: readonly Start[] = [
  "waiting",
  "waiting, and leaving",
  "failed",
  "failed, and leaving",
  "done",
];

const STATUS = {
  waiting: "pending",
  "waiting, and leaving": "pending",
  failed: "failed",
  "failed, and leaving": "failed",
  done: "done",
} as const satisfies Record<Start, string>;

async function storedFiles(): Promise<string[]> {
  const { objects } = await env.IMPORTS.list({ prefix: "imports/" });
  return objects.map(({ key }) => key);
}

/**
 * An import of the activity, with its file: just uploaded, failed on an
 * earlier message, or read into a run.
 */
async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    imports,
    runConditions,
    runs,
  ]);
  const files = await storedFiles();
  for (const key of files) await env.IMPORTS.delete(key);
  const importId = newUlid();
  const r2Key = importFileKeyFor(userId, importId, "gpx");
  const isDone = start === "done";
  const hasFailed = start.startsWith("failed");
  const runId = isDone
    ? await makeRun({ userId, startedAt: Date.UTC(2026, 7, 15, 12) / 1000 })
    : newUlid();
  if (!isDone) await env.IMPORTS.put(r2Key, gpx);
  await db.insert(imports).values({
    id: importId,
    userId,
    r2Key,
    garminActivityId: ACTIVITY,
    status: STATUS[start],
    failureReason: hasFailed ? "It didn't work." : undefined,
    claimedBy: start.startsWith("waiting") ? undefined : newUlid(),
    runId: isDone ? runId : undefined,
    createdAt: EARLIER,
  });
  if (hasFailed) {
    await oweInCore(
      { kind: "import_file_expire", payload: { userId, key: r2Key } },
      NOW + 86_400,
    );
  }
  if (start.endsWith("and leaving")) await request(sessionId);
  vi.setSystemTime(NOW * 1000);
  return {
    sessionId,
    runId,
    importId,
    names: { RUNNER: userId, RUN: runId, IMPORT: importId },
  };
}

describe("a delivery that settles its import", () => {
  it.each([
    ["saved as a run", "done", false],
    ["ended as a duplicate of a logged run", "duplicate", true],
  ])(
    "owes the file's deletion once when the import is %s",
    async (_, status, isLogged) => {
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { importId, names } = await seed("waiting");
      if (isLogged) {
        const startedAt = Date.UTC(2026, 7, 15, 12) / 1000;
        await makeRun({ userId: names.RUNNER ?? "", startedAt });
      }
      const oweFileDelete = vi.fn(oweImportFileDeleteInCore);

      await delivered(importJob(importId), { ...deps, oweFileDelete });

      expect(await db.select().from(imports)).toMatchObject([{ status }]);
      expect(oweFileDelete).toHaveBeenCalledTimes(1);
    },
  );
});

describeWriters("imports", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ names }) =>
    [
      await leftIn([imports, runs, notifications, gaveUp, user], names),
      named(
        JSON.stringify([
          await db
            .select({ kind: outbox.kind, payload: outbox.payload })
            .from(outbox)
            .orderBy(outbox.dedupeKey),
          await storedFiles(),
        ]),
        names,
      ),
    ].join("\n--\n"),
  rows: () => db.select().from(imports),
});
