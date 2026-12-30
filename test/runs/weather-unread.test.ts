import { afterEach, describe, expect, it, vi } from "vitest";

import { runs } from "../../src/db/schema-core";
import { env, primaryCoreDb } from "../../src/env";
import { newUlid } from "../../src/lib/ids";
import { getRunSummary, listRunPage } from "../../src/modules/runs/service";

/**
 * Law 5 on the runs list and a run's own page (#1582): the weather is a
 * second D1, and a read of it that throws leaves the runs on screen. Each
 * says the weather was not read, never that a run has none.
 */
const failure = new Error("weather down");
const report = vi.fn();
const START = Date.UTC(2025, 7, 12, 12) / 1000;
const DAY_S = 86_400;

function weatherGoesDown(): void {
  vi.spyOn(env.DIALED_WEATHER, "prepare").mockImplementation(() => {
    throw failure;
  });
}

async function aRun(
  userId: string,
  weatherStatus: "attached" | "failed",
  startedAt = START,
): Promise<string> {
  const id = newUlid();
  await primaryCoreDb().insert(runs).values({
    id,
    userId,
    source: "manual",
    title: "A run",
    startedAt,
    durationS: 1800,
    distanceM: 5000,
    lat: 44.98,
    lng: -93.27,
    weatherStatus,
  });
  return id;
}

afterEach(() => {
  vi.restoreAllMocks();
  report.mockClear();
});

describe("while the weather can't be read", () => {
  it.each(["attached", "failed"] as const)(
    "a run's page shows a run whose weather is %s, with nothing to set",
    async (weatherStatus) => {
      const userId = newUlid();
      const runId = await aRun(userId, weatherStatus);
      weatherGoesDown();

      const run = await getRunSummary(primaryCoreDb(), userId, runId, report);

      expect(run).toMatchObject({
        id: runId,
        distanceM: 5000,
        conditions: undefined,
        isWeatherUnread: true,
        canSetConditions: false,
      });
      expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
        runId,
        surface: "run-page-conditions",
      });
    },
  );

  it("the runs list shows its runs, and counts the month it stops in", async () => {
    const userId = newUlid();
    const newest = await aRun(userId, "attached");
    await aRun(userId, "attached", START - DAY_S);
    weatherGoesDown();

    const page = await listRunPage(primaryCoreDb(), userId, 1, report);

    expect(page.runs.map((run) => [run.id, run.isWeatherUnread])).toEqual([
      [newest, true],
    ]);
    expect(page.cutMonth).toEqual({ month: "August 2025", count: 2 });
    // The listed runs, then the rest of the month.
    const told = { userId, surface: "runs-list-conditions" };
    expect(report.mock.calls).toEqual([
      [failure, told],
      [failure, told],
    ]);
  });
});

it("a run's page has no run to show for one that is not the runner's", async () => {
  const runId = await aRun(newUlid(), "attached");
  expect(
    await getRunSummary(primaryCoreDb(), newUlid(), runId, report),
  ).toBeUndefined();
});

it("a run whose weather is read and missing can still have it set", async () => {
  const userId = newUlid();
  const runId = await aRun(userId, "failed");
  expect(
    await getRunSummary(primaryCoreDb(), userId, runId, report),
  ).toMatchObject({ isWeatherUnread: false, canSetConditions: true });
  expect(report).not.toHaveBeenCalled();
});
