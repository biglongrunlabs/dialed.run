import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runConditions, runs } from "../../src/db/schema-core";
import {
  manualConditions,
  weatherObservations,
} from "../../src/db/schema-weather";
import { env, primaryCoreDb } from "../../src/env";
import type { WeatherObservation } from "../../src/lib/contracts";
import { newUlid, type Ulid } from "../../src/lib/ids";
import { retimeRun } from "../../src/modules/runs/service";
import {
  attachObservation,
  conditionsForRuns,
  recordManualObservation,
  retryPendingWeather,
} from "../../src/modules/weather";
import { weatherHalfOf } from "../../src/lib/contracts";
import {
  clearWeatherHalves,
  weatherHalfStatements,
} from "../../src/modules/weather/run-conditions-copy";
import { beforeNextWriteBatch, beforeWriteBatch } from "../before-write-batch";
import { gaveUpRow } from "../gave-up-rows";
import {
  cacheKeyFor,
  upsertRealObservation,
} from "../../src/modules/weather/store";
import { mockVisualCrossing } from "./fixtures/visual-crossing-observation";

/**
 * Weather's half of `run_conditions` (D-175, design 189): written in the
 * batch that settles a run, from the same derivation the feed reads, and
 * cleared by the hourly cron when the run is owed weather again.
 */

const HOUR = 3600;
/**
A settled hour long past, at the top of the hour.
*/
const STARTED = 1_768_485_600;
const PLACE = { lat: 44.98, lng: -93.27 };

function core() {
  return drizzle(env.DIALED_CORE);
}

async function insertRun(
  overrides: Partial<typeof runs.$inferInsert> = {},
): Promise<Ulid> {
  const id = newUlid();
  await core()
    .insert(runs)
    .values({
      id,
      userId: newUlid(),
      source: "manual",
      startedAt: STARTED,
      durationS: 1800,
      distanceM: 5000,
      ...PLACE,
      indoor: false,
      title: "Test run",
      ...overrides,
    });
  return id;
}

function reading(feelsLikeC: number, precipMm = 0): WeatherObservation {
  return {
    tempC: feelsLikeC + 2,
    feelsLikeC,
    humidity: 60,
    windKph: 8,
    precipMm,
    condition: "clear",
  };
}

async function cache(
  hourOffset: number,
  observation: WeatherObservation,
): Promise<void> {
  const key = cacheKeyFor(
    PLACE.lat,
    PLACE.lng,
    new Date((STARTED + hourOffset * HOUR) * 1000),
  );
  await upsertRealObservation(key, observation);
}

async function copyOf(runId: string) {
  const [row] = await core()
    .select()
    .from(runConditions)
    .where(eq(runConditions.runId, runId));
  return row;
}

/**
One column of a run's copy.
*/
async function copied<K extends keyof typeof runConditions.$inferSelect>(
  runId: string,
  column: K,
) {
  const row = await copyOf(runId);
  return row?.[column];
}

/**
Asserts the run's copy holds no weather half, and returns the row.
*/
async function expectNoWeather(runId: string) {
  const row = await copyOf(runId);
  expect(row).toBeDefined();
  for (const column of [
    "feelsLikeC",
    "minFeelsLikeC",
    "maxFeelsLikeC",
    "precipClass",
    "source",
  ] as const) {
    expect(row?.[column]).toBeNull();
  }
  return row;
}

/**
What the derivation says now, as the weather half's columns.
*/
async function liveHalfOf(runId: string) {
  const [run] = await core().select().from(runs).where(eq(runs.id, runId));
  if (run === undefined) throw new Error("no such run");
  const derived = await conditionsForRuns([run]);
  const conditions = derived.get(runId);
  if (conditions === undefined) throw new Error("no conditions");
  return weatherHalfOf(conditions);
}

function nothing(): void {
  /*
   * Swallows the degraded paths' warnings.
   */
}

beforeEach(async () => {
  await core().delete(runConditions);
  await core().delete(runs);
  await drizzle(env.DIALED_WEATHER).delete(weatherObservations);
  await drizzle(env.DIALED_WEATHER).delete(manualConditions);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the weather half, written as a run settles", () => {
  it("copies what the derivation says, start, coldest and warmest", async () => {
    // Three hours: it set out at 4, dipped to 1, finished at 9.
    const runId = await insertRun({ durationS: 2 * HOUR + 600 });
    await cache(0, reading(4));
    await cache(1, reading(1));
    await cache(2, reading(9, 3));

    expect(await attachObservation(runId)).toBe("attached");

    const row = await copyOf(runId);
    expect(row).toMatchObject({
      feelsLikeC: 4,
      minFeelsLikeC: 1,
      maxFeelsLikeC: 9,
      // The starting hour's, as every reader's precipitation is.
      precipClass: "dry",
      source: "visualcrossing",
    });
    // Pinned against a live derivation, not restated: derive, don't mirror.
    expect(row).toMatchObject(await liveHalfOf(runId));
  });

  it("names the runner, whose purge deletes it", async () => {
    const userId = newUlid();
    const runId = await insertRun({ userId });
    await cache(0, reading(6));
    await attachObservation(runId);
    expect(await copied(runId, "userId")).toBe(userId);
  });

  it("copies nothing for a run deleted before it settles", async () => {
    const runId = await insertRun();
    await cache(0, reading(6));
    const deleted = beforeNextWriteBatch(() =>
      core().delete(runs).where(eq(runs.id, runId)),
    );
    await attachObservation(runId);
    expect(deleted.fired()).toBe(true);
    expect(await copyOf(runId)).toBeUndefined();
  });

  it("classes the starting hour's precipitation", async () => {
    const runId = await insertRun();
    await cache(0, reading(6, 3));
    await attachObservation(runId);
    expect(await copied(runId, "precipClass")).toBe("wet");
  });

  it("copies a band its runner set, tagged manual", async () => {
    vi.spyOn(console, "warn").mockImplementation(nothing);
    const runId = await insertRun({ weatherStatus: "failed" });
    await recordManualObservation(runId, 3);
    const row = await copyOf(runId);
    expect(row?.source).toBe("manual");
    // A band is one pick for the whole run: its span is that one point.
    expect(row?.feelsLikeC).toStrictEqual(expect.any(Number));
    expect(row?.minFeelsLikeC).toBe(row?.feelsLikeC);
    expect(row?.maxFeelsLikeC).toBe(row?.feelsLikeC);
    expect(row).toMatchObject(await liveHalfOf(runId));
  });

  it.each([
    ["no place", { lat: undefined, lng: undefined }],
    ["half a place", { lng: undefined }],
  ])(
    "reads back and copies the band of a run with %s (#1813)",
    async (_, place) => {
      const runId = await insertRun({ ...place, weatherStatus: "failed" });
      // A run with a place beside it, so the batch reads the cache too.
      const placed = await insertRun();
      await cache(0, reading(6));

      await recordManualObservation(runId, 3);

      const derived = await conditionsForRuns(
        await core()
          .select()
          .from(runs)
          .where(inArray(runs.id, [runId, placed])),
      );
      expect(derived.get(runId)).toMatchObject({ tempC: 3, source: "manual" });
      expect(derived.get(placed)).toMatchObject({ feelsLikeC: 6 });
      expect(await copied(runId, "source")).toBe("manual");
    },
  );

  it("gives a run with no place and no band no conditions", async () => {
    await insertRun({ lat: undefined, lng: undefined });
    const derived = await conditionsForRuns(await core().select().from(runs));
    expect(derived.size).toBe(0);
  });

  it("leaves feed's half as it was", async () => {
    const runId = await insertRun();
    await core()
      .insert(runConditions)
      .values({
        runId,
        userId: newUlid(),
        verdict: -1,
        entryCreatedAt: STARTED + HOUR,
        entryShared: true,
      });
    await cache(0, reading(6));
    await attachObservation(runId);
    expect(await copyOf(runId)).toMatchObject({
      verdict: -1,
      entryCreatedAt: STARTED + HOUR,
      entryShared: true,
      feelsLikeC: 6,
    });
  });

  it("writes nothing for a run still owed hours", async () => {
    vi.spyOn(console, "warn").mockImplementation(nothing);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    const runId = await insertRun();
    expect(await attachObservation(runId)).toBe("pending");
    expect(await copyOf(runId)).toBeUndefined();
  });
});

/**
Moves the run, as an edit of its time does, and owes it its new hours.
*/
async function retime(
  runId: string,
  to: Readonly<{ startedAt?: number; durationS?: number }>,
): Promise<void> {
  await core()
    .update(runs)
    .set({ ...to, weatherStatus: "pending" })
    .where(eq(runs.id, runId));
}

describe("a copy ready to write when the run is retimed (#2489)", () => {
  it.each([
    ["moved to a new start", { startedAt: STARTED + 3 * HOUR }],
    ["made longer", { durationS: 3 * HOUR + 600 }],
  ])("keeps the new hours' copy of a run %s", async (_how, to) => {
    const runId = await insertRun();
    await cache(0, reading(4));
    await cache(1, reading(5));
    await cache(2, reading(6));
    await cache(3, reading(12));
    const moved = beforeNextWriteBatch(async () => {
      await retime(runId, to);
      expect(await attachObservation(runId)).toBe("attached");
    });

    await attachObservation(runId);

    expect(moved.fired()).toBe(true);
    expect(await copied(runId, "maxFeelsLikeC")).toBe(12);
    expect(await copyOf(runId)).toMatchObject(await liveHalfOf(runId));
  });

  it("copies the hours it settled, for a run moved away and back", async () => {
    const runId = await insertRun();
    await cache(3, reading(12));
    // The run is elsewhere from the provider's answer until the write.
    const provider = mockVisualCrossing();
    const answer = provider.getMockImplementation();
    provider.mockImplementationOnce(async (input, init) => {
      await retime(runId, { startedAt: STARTED + 3 * HOUR });
      if (answer === undefined) throw new Error("the fixture has no answer");
      return answer(input, init);
    });
    beforeNextWriteBatch(() => retime(runId, { startedAt: STARTED }));

    expect(await attachObservation(runId)).toBe("attached");

    expect(await copyOf(runId)).toMatchObject(await liveHalfOf(runId));
  });

  it("keeps the new hours' copy when a band finds the old hour's reading", async () => {
    const runId = await insertRun({ weatherStatus: "failed" });
    await cache(0, reading(4));
    await cache(3, reading(12));
    beforeNextWriteBatch(async () => {
      await retime(runId, { startedAt: STARTED + 3 * HOUR });
      await attachObservation(runId);
    });

    await recordManualObservation(runId, 3);

    expect(await copied(runId, "feelsLikeC")).toBe(12);
  });

  it("copies a band whatever the run's times are, since it answers for the run", async () => {
    vi.spyOn(console, "warn").mockImplementation(nothing);
    const runId = await insertRun({ weatherStatus: "failed" });
    beforeNextWriteBatch(() =>
      retime(runId, { startedAt: STARTED + 3 * HOUR }),
    );

    await recordManualObservation(runId, 3);

    expect(await copied(runId, "source")).toBe("manual");
  });
});

/**
 * A provider that is down, with `meanwhile` landing while the run waits
 * at its new start.
 */
function downWith(meanwhile: () => Promise<unknown>) {
  vi.spyOn(console, "warn").mockImplementation(nothing);
  return vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("down"))
    .mockImplementationOnce(async () => {
      await meanwhile();
      throw new Error("down");
    });
}

async function runRow(runId: string) {
  const [run] = await core().select().from(runs).where(eq(runs.id, runId));
  return run;
}

describe("a move undone because its new hour has no weather (#2569)", () => {
  const MOVED = STARTED + 3 * HOUR;

  /**
  Moves the run to an hour the provider has nothing for.
  */
  function moveInVain(runId: Ulid, userId: string) {
    return retimeRun(primaryCoreDb(), { attach: attachObservation }, userId, {
      runId,
      startedAt: MOVED,
      shownStartedAt: STARTED,
    });
  }

  it("keeps a run settled on its start hour alone settled, with the provider still down at the next pass", async () => {
    const userId = newUlid();
    // Two hours long, and given up on with only its first hour saved: the
    // band its runner sets finds that hour's reading.
    const runId = await insertRun({
      userId,
      source: "health",
      durationS: 2 * HOUR,
      weatherStatus: "failed",
    });
    await cache(0, reading(4));
    await recordManualObservation(runId, 9);
    const settled = await copyOf(runId);
    downWith(() => Promise.resolve());

    expect(await moveInVain(runId, userId)).toBe("no-weather");
    await retryPendingWeather(nothing);

    expect(settled).toMatchObject({ feelsLikeC: 4 });
    expect(await copyOf(runId)).toStrictEqual(settled);
    expect(await runRow(runId)).toMatchObject({
      startedAt: STARTED,
      weatherStatus: "attached",
    });
    expect(await gaveUpRow("weather", runId)).toBeUndefined();
  });

  it("gives back at once what the hourly cron cleared and listed while it was moved", async () => {
    const userId = newUlid();
    const runId = await insertRun({ userId, source: "health" });
    await cache(0, reading(4));
    await attachObservation(runId);
    const settled = await copyOf(runId);
    // The run is long past its window, so the pass gives up on it as well.
    let whileMoved: unknown;
    downWith(async () => {
      await retryPendingWeather(nothing);
      whileMoved = {
        feelsLike: String(await copied(runId, "feelsLikeC")),
        listed: await gaveUpRow("weather", runId),
      };
    });

    expect(await moveInVain(runId, userId)).toBe("no-weather");

    expect(whileMoved).toMatchObject({
      feelsLike: "null",
      listed: { kind: "weather" },
    });
    expect(settled).toMatchObject({ feelsLikeC: 4 });
    expect(await copyOf(runId)).toStrictEqual(settled);
    expect(await runRow(runId)).toMatchObject({
      startedAt: STARTED,
      weatherStatus: "attached",
    });
    expect(await gaveUpRow("weather", runId)).toBeUndefined();
  });

  it("leaves a run that had given up on the Desk's list", async () => {
    const userId = newUlid();
    const runId = await insertRun({
      userId,
      source: "health",
      weatherStatus: "pending",
    });
    downWith(() => Promise.resolve());
    await retryPendingWeather(nothing);
    const listed = await gaveUpRow("weather", runId);

    expect(await moveInVain(runId, userId)).toBe("no-weather");

    expect(listed).toMatchObject({ kind: "weather" });
    expect(await gaveUpRow("weather", runId)).toStrictEqual(listed);
    expect(await runRow(runId)).toMatchObject({
      startedAt: STARTED,
      weatherStatus: "failed",
    });
  });

  it.each([
    ["at its new start, settled by a retry", MOVED, "attached"],
    ["at its old start, given up on since", STARTED, "failed"],
  ] as const)(
    "writes nothing for a run that is now %s",
    async (_where, startedAt, weatherStatus) => {
      const userId = newUlid();
      const runId = await insertRun({ userId, source: "health" });
      await cache(0, reading(4));
      await attachObservation(runId);
      downWith(async () => {
        await retryPendingWeather(nothing);
      });
      const overtaken = beforeWriteBatch(2, () =>
        core()
          .update(runs)
          .set({ startedAt, weatherStatus })
          .where(eq(runs.id, runId)),
      );

      await moveInVain(runId, userId);

      expect(overtaken.fired()).toBe(true);
      expect(await runRow(runId)).toMatchObject({ startedAt, weatherStatus });
      await expectNoWeather(runId);
      expect(await gaveUpRow("weather", runId)).toBeDefined();
    },
  );
});

describe("weatherHalfStatements", () => {
  it("is empty for a run that is gone", async () => {
    expect(await weatherHalfStatements(core(), newUlid())).toStrictEqual([]);
  });

  it("clears the weather half of a run with no conditions to copy", async () => {
    const runId = await insertRun();
    await core().insert(runConditions).values({
      runId,
      userId: newUlid(),
      feelsLikeC: 6,
      minFeelsLikeC: 6,
      maxFeelsLikeC: 6,
      precipClass: "dry",
      source: "visualcrossing",
      verdict: 0,
    });
    const statements = await weatherHalfStatements(core(), runId);
    for (const statement of statements) await statement;
    const row = await expectNoWeather(runId);
    expect(row?.verdict).toBe(0);
  });
});

describe("the hourly cron's repair", () => {
  it("clears a stale half on a run owed weather again, and keeps feed's", async () => {
    vi.spyOn(console, "warn").mockImplementation(nothing);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    const runId = await insertRun({ weatherStatus: "pending" });
    const settled = await insertRun({ weatherStatus: "attached" });
    for (const id of [runId, settled]) {
      await core().insert(runConditions).values({
        runId: id,
        userId: newUlid(),
        feelsLikeC: 6,
        minFeelsLikeC: 6,
        maxFeelsLikeC: 6,
        precipClass: "dry",
        source: "visualcrossing",
        verdict: 1,
      });
    }

    await retryPendingWeather(nothing);

    const row = await expectNoWeather(runId);
    expect(row?.verdict).toBe(1);
    // A settled run is not the cron's to touch.
    expect(await copied(settled, "feelsLikeC")).toBe(6);
  });

  it("keeps the half of a run attached after the cron read it as pending (#1342)", async () => {
    const attached = await insertRun({ weatherStatus: "pending" });
    const owed = await insertRun({ weatherStatus: "pending" });
    await core()
      .insert(runConditions)
      .values({ runId: owed, userId: newUlid(), feelsLikeC: 6 });
    // What the cron holds from its read. The import, or a Retry, attaches
    // one of the two before the clear is sent.
    const read = [attached, owed];
    await cache(0, reading(-3));
    expect(await attachObservation(attached)).toBe("attached");

    await clearWeatherHalves(core(), read);

    expect(await copied(attached, "feelsLikeC")).toBe(-3);
    expect(await copied(attached, "source")).toBe("visualcrossing");
    await expectNoWeather(owed);
  });

  it("writes a fresh half for a pending run that settles on this pass", async () => {
    const runId = await insertRun({ weatherStatus: "pending" });
    await cache(0, reading(-3));
    await retryPendingWeather(nothing);
    expect(await copied(runId, "feelsLikeC")).toBe(-3);
  });
});
