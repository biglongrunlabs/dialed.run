/**
 * Every function that writes `run_conditions`, run in every gap of every
 * other (#1595, design 502).
 */
import { drizzle } from "drizzle-orm/d1";
import { vi } from "vitest";

import {
  gaveUp,
  outfitEntries,
  outfitEntryItems,
  runConditions,
  runs,
  wardrobeItems,
} from "../../src/db/schema-core";
import { weatherObservations } from "../../src/db/schema-weather";
import { env } from "../../src/env";
import { newUlid, ulidSchema } from "../../src/lib/ids";
import {
  attachKit,
  submitVerdict,
} from "../../src/modules/feed/entries/entries";
import {
  deleteRuns,
  retractEntry,
} from "../../src/modules/feed/entries/retract";
import {
  attachObservation,
  retryPendingWeather,
} from "../../src/modules/weather/attach";
import {
  deleteAllFrom,
  makeEntry,
  makeItem,
  makeObservation,
  makeRun,
  revisionOf,
  syncRunConditions,
} from "../feed/helpers";
import { noPurge } from "../purge-spy";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  gatesOf,
  leftIn,
  NOW,
  onlyRunner,
  purge,
  request,
  rethrow,
} from "./world";

const WEATHERS_HALF = "weather/run-conditions-copy.ts weatherHalfStatements";
const FEEDS_HALF = "feed/conditions/run-conditions-entry.ts entryHalfStatement";

interface World {
  readonly sessionId: string;
  readonly runId: string;
  readonly entryId: string;
  readonly itemId: string;
  readonly seenRevision: number;
  readonly names: Readonly<Record<string, string>>;
}

/**
A runner's press, for the runner the app's gate lets in.
*/
function pressed(
  act: (userId: string, world: World) => Promise<unknown>,
): RegisteredWriter<World>["prepare"] {
  return (world) =>
    Promise.resolve(async () =>
      act(await gatesOf(world.sessionId).requireUserId(), world),
    );
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the run's weather comes",
    sites: [WEATHERS_HALF],
    prepare: ({ runId }) =>
      Promise.resolve(() => attachObservation(ulidSchema.parse(runId))),
  },
  {
    name: "the hourly retry",
    sites: ["weather/run-conditions-copy.ts clearWeatherHalves", WEATHERS_HALF],
    prepare: () => Promise.resolve(() => retryPendingWeather(rethrow)),
  },
  {
    name: "the runner logs a kit",
    sites: [FEEDS_HALF],
    prepare: pressed((userId, { runId, itemId }) =>
      attachKit({
        userId,
        runId,
        itemIds: [itemId],
        idempotencyKey: newUlid(),
      }),
    ),
  },
  {
    name: "the runner saves a verdict",
    sites: [FEEDS_HALF],
    prepare: pressed((userId, { entryId, seenRevision }) =>
      submitVerdict(
        {
          userId,
          entryId,
          verdict: 1,
          audience: "private",
          tags: [],
          itemFlags: [],
          seenRevision,
        },
        noPurge,
      ),
    ),
  },
  {
    name: "the runner deletes the kit",
    sites: ["feed/conditions/run-conditions-entry.ts clearEntryHalves"],
    prepare: pressed((userId, { entryId }) =>
      retractEntry(db, userId, entryId, rethrow, noPurge),
    ),
  },
  {
    name: "the runner deletes the run",
    sites: ["feed/conditions/run-conditions-entry.ts deleteRunCopies"],
    prepare: pressed((userId, { runId }) =>
      deleteRuns(db, userId, [runId], rethrow, noPurge),
    ),
  },
  {
    name: "the purge",
    sites: ["account/purge/purge.ts deleteAccountRows"],
    prepare: () => Promise.resolve(purge),
  },
];

type Start = "no kit" | "a kit" | "a kit, and leaving";

const STARTS: readonly Start[] = ["no kit", "a kit", "a kit, and leaving"];

/**
 * A run whose weather is owed again: it was settled once, so its copy
 * holds an old half, and its hour is in the cache for the next try.
 */
async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    outfitEntryItems,
    outfitEntries,
    runConditions,
    runs,
    wardrobeItems,
  ]);
  await deleteAllFrom(drizzle(env.DIALED_WEATHER), [weatherObservations]);
  const startedAt = NOW - 4 * 3600;
  const runId = await makeRun({ userId, startedAt, weatherStatus: "pending" });
  const itemId = await makeItem({ userId });
  // With no kit, a page left open holds the id of one that is gone.
  const entryId =
    start === "no kit"
      ? newUlid()
      : await makeEntry({
          userId,
          runId,
          itemIds: [itemId],
          verdict: 0,
          createdAt: EARLIER,
        });
  await makeObservation({
    lat: 44.98,
    lng: -93.27,
    startedAt,
    tempC: 6,
    feelsLikeC: 5,
    now: NOW,
  });
  await syncRunConditions();
  await db.update(runConditions).set({ feelsLikeC: 21 });
  const seenRevision = await revisionOf(entryId);
  if (start === "a kit, and leaving") await request(sessionId);
  vi.setSystemTime(NOW * 1000);
  return {
    sessionId,
    runId,
    entryId,
    itemId,
    seenRevision,
    names: { RUNNER: userId, RUN: runId, ENTRY: entryId, GARMENT: itemId },
  };
}

describeWriters("runConditions", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: ({ names }) =>
    leftIn([runConditions, outfitEntries, runs, gaveUp], names),
  rows: () => db.select().from(runConditions),
});
