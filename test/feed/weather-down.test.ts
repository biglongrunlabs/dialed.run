import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { env } from "../../src/env";
import {
  attachContext,
  ownRunConditions,
} from "../../src/modules/feed/attach/attach-context";
import { verdictBacklog } from "../../src/modules/feed/attach/backlog";
import { entryConditionsOrNone } from "../../src/modules/feed/conditions/conditions";
import { getEntryDetail } from "../../src/modules/feed/entries/entries";
import {
  otherProfile,
  ownProfile,
} from "../../src/modules/feed/following/profiles";
import { publicKitRead } from "../../src/modules/feed/public-web/public-kit";
import { publicProfileRead } from "../../src/modules/feed/public-web/public-profile";
import { userProfiles } from "../../src/db/schema-core";
import {
  makeEntry,
  makeItem,
  makeObservation,
  makeRun,
  makeUser,
  makeVerifiedUser,
  NOW,
  resetTables,
  SETTLED_AGO,
} from "./helpers";

/**
 * Law 5 on every page that shows a run's conditions (#1582): they are read
 * from the weather database, a second D1, and a read of it that throws
 * costs the page those conditions and nothing else. Each run here has an
 * observation, so a page with no conditions is the failure's doing.
 */
const PLACE = { lat: 44.98, lng: -93.27 };
const STARTED = NOW - SETTLED_AGO;
const failure = new Error("weather down");
const report = vi.fn();

function weatherGoesDown(): void {
  vi.spyOn(env.DIALED_WEATHER, "prepare").mockImplementation(() => {
    throw failure;
  });
}

/**
A run whose weather is in the cache.
*/
async function observedRun(userId: string): Promise<string> {
  await makeObservation({
    ...PLACE,
    startedAt: STARTED,
    now: NOW,
    tempC: 5,
    feelsLikeC: 3,
  });
  return makeRun({ userId, ...PLACE, startedAt: STARTED });
}

/**
A runner with one PUBLIC kit, on a public profile.
*/
async function publicKit() {
  const runner = await makeVerifiedUser({ username: "weatherless" });
  await drizzle(env.DIALED_CORE)
    .update(userProfiles)
    .set({ publicProfile: true });
  const runId = await observedRun(runner);
  const entryId = await makeEntry({
    userId: runner,
    runId,
    audience: "world",
    verdict: 0,
  });
  return { runner, runId, entryId };
}

beforeEach(async () => {
  await resetTables();
  report.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("while the weather can't be read", () => {
  it("your profile lists your kits", async () => {
    const { runner, entryId } = await publicKit();
    weatherGoesDown();
    const profile = await ownProfile(runner, report);
    expect(profile.recentEntries.map((e) => [e.entryId, e.conditions])).toEqual(
      [[entryId, undefined]],
    );
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      userId: runner,
      surface: "own-profile-conditions",
    });
  });

  it("your profile still offers the latest run as the next step", async () => {
    const runner = await makeUser();
    const runId = await observedRun(runner);
    weatherGoesDown();
    const profile = await ownProfile(runner, report);
    expect(profile.nextStep).toEqual({ runId, conditions: undefined });
    expect(report).toHaveBeenCalledWith(failure, {
      userId: runner,
      surface: "own-profile-next-step",
    });
  });

  it("another runner's profile lists their kits", async () => {
    const { runner, entryId } = await publicKit();
    const viewer = await makeUser();
    weatherGoesDown();
    const profile = await otherProfile(runner, viewer, report);
    expect(
      profile?.recentPublicEntries.map((e) => [e.entryId, e.conditions]),
    ).toEqual([[entryId, undefined]]);
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      userId: viewer,
      surface: "runner-profile-conditions",
    });
  });

  it("the open web's profile lists its kits", async () => {
    const { runner, entryId } = await publicKit();
    weatherGoesDown();
    const read = await publicProfileRead("weatherless", false, report);
    expect(read?.profile.kits.map((kit) => kit.entryId)).toEqual([entryId]);
    expect(read?.profile.kits[0]).not.toHaveProperty("conditions");
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      runnerId: runner,
      surface: "public-profile-conditions",
    });
  });

  it("the open web's kit shows its kit", async () => {
    const { entryId } = await publicKit();
    weatherGoesDown();
    const read = await publicKitRead(entryId, report);
    expect(read?.kit).toMatchObject({ entryId, verdict: 0 });
    expect(read?.kit).not.toHaveProperty("conditions");
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      entryId,
      surface: "public-kit-conditions",
    });
  });

  it("a kit's own page shows it", async () => {
    const { runner, entryId } = await publicKit();
    weatherGoesDown();
    const entry = await getEntryDetail(entryId, runner, report);
    expect(entry).toMatchObject({ id: entryId, conditions: undefined });
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      entryId,
      surface: "entry-detail-conditions",
    });
  });

  it("a run can still be given a kit", async () => {
    const runner = await makeUser();
    const runId = await observedRun(runner);
    const itemId = await makeItem({ userId: runner });
    weatherGoesDown();
    const context = await attachContext(runner, runId);
    expect(context?.conditions).toBeUndefined();
    expect(JSON.stringify(context?.groups)).toContain(itemId);
    await ownRunConditions(runner, runId, report);
    expect(report).toHaveBeenCalledExactlyOnceWith(failure, {
      runId,
      surface: "attach-conditions",
    });
  });

  it("the runs waiting for a verdict are listed, with no suggestion", async () => {
    const runner = await makeUser();
    const worn = await observedRun(runner);
    await makeEntry({ userId: runner, runId: worn, verdict: 0 });
    const waiting = await makeRun({ userId: runner, ...PLACE });
    weatherGoesDown();
    const backlog = await verdictBacklog(runner, report);
    expect(
      backlog.rows.map((r) => [r.runId, r.conditions, r.suggestion]),
    ).toEqual([[waiting, undefined, undefined]]);
    // The row's own conditions, and the history a suggestion is drawn from.
    expect(report.mock.calls).toEqual([
      [failure, { userId: runner, surface: "backlog-conditions" }],
      [failure, { userId: runner, surface: "backlog-conditions" }],
    ]);
  });
});

it("a read of the runs themselves still fails", async () => {
  const lost = new Error("core down");
  vi.spyOn(env.DIALED_CORE, "prepare").mockImplementation(() => {
    throw lost;
  });
  await expect(
    entryConditionsOrNone(
      drizzle(env.DIALED_CORE),
      [{ runId: "01J00000000000000000000000" }],
      {},
      report,
    ),
  ).rejects.toThrow();
  expect(report).not.toHaveBeenCalled();
});
