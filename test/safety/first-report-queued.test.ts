import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  entryPhotos,
  notifications,
  outbox,
  outfitEntries,
  reports,
  reviewQueue,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import { todayCounts } from "../../src/modules/ops/desk/desk";
import {
  fileReport,
  reconcileUnhiddenReports,
} from "../../src/modules/safety/reports/reports";
import { resolveReview } from "../../src/modules/safety/review";
import { releaseReview } from "../../src/modules/safety/review/review";
import {
  releaseHolds,
  waitingHoldsSince,
} from "../../src/modules/safety/review/release";
import { moderationThresholds } from "../../src/modules/safety/screening";
import { reportersToHide } from "../../src/modules/safety/screening/thresholds";
import type { ReportReason } from "../../src/modules/safety/rules";
import {
  beforeEachWriteBatch,
  beforeNextWrite,
  beforeNextWriteBatch,
  beforeWriteBatch,
} from "../before-write-batch";
import { noPurge } from "../purge-spy";
import { oweInCore, oweInCoreWhere } from "../queue-fakes";
import {
  makeEntry,
  makeRun,
  makeUser,
  makeVerifiedUser,
  opened,
  resetSafetyTables,
} from "./helpers";
import { REPORT_HIDES_FLOOR } from "../../src/modules/safety/limits/breakers";

/**
 * Every report goes in front of a person (owner, 2026-12-24): one whose
 * subject is under its reporters' bar queues it and hides nothing, and the
 * hourly sweep finishes a hide a stopped Worker left undone, on a subject
 * already in the queue too.
 */

const ADMINS = env.ADMIN_USER_IDS;
const THRESHOLDS = env.MODERATION_THRESHOLDS;

function core() {
  return drizzle(env.DIALED_CORE);
}

/**
The reporters an ordinary reason needs, from the test config (design 183).
*/
function bar(): number {
  return reportersToHide("spam", moderationThresholds());
}

/**
A bar with room for a second report under it.
*/
function barOfThree(): void {
  const thresholds = moderationThresholds();
  Reflect.set(
    env,
    "MODERATION_THRESHOLDS",
    JSON.stringify({
      ...thresholds,
      reports: { ...thresholds?.reports, spam: 3 },
    }),
  );
  expect(bar()).toBe(3);
}

async function sharedKit(): Promise<{ author: string; entryId: string }> {
  const author = await makeUser();
  const runId = await makeRun({ userId: author });
  const entryId = await makeEntry({
    userId: author,
    runId,
    audience: "runners",
  });
  return { author, entryId };
}

async function report(entryId: string, reason: ReportReason = "spam") {
  const reporterId = await makeUser();
  const result = await fileReport(
    { reporterId, subjectType: "entry", subjectId: entryId, reason },
    oweInCore,
    noPurge,
  );
  return { reporterId, result };
}

/**
A report whose Worker stopped before the hide: its row, and nothing else.
*/
async function reportThatStopped(
  entryId: string,
  createdAt: number,
  reason: ReportReason = "spam",
): Promise<void> {
  await core()
    .insert(reports)
    .values({
      id: newUlid(),
      reporterId: await makeUser(),
      subjectType: "entry",
      subjectId: entryId,
      reason,
      createdAt,
    });
}

async function rowsOf(entryId: string) {
  return core()
    .select({
      id: reviewQueue.id,
      source: reviewQueue.source,
      status: reviewQueue.status,
      openedAt: reviewQueue.openedAt,
      hid: reviewQueue.hid,
    })
    .from(reviewQueue)
    .where(
      and(
        eq(reviewQueue.subjectType, "entry"),
        eq(reviewQueue.subjectId, entryId),
      ),
    );
}

async function rowOf(entryId: string) {
  const [row, ...others] = await rowsOf(entryId);
  if (row === undefined || others.length > 0) throw new Error("not one row");
  return row;
}

async function statusOf(entryId: string): Promise<string | undefined> {
  const [row] = await core()
    .select({ status: outfitEntries.moderationStatus })
    .from(outfitEntries)
    .where(eq(outfitEntries.id, entryId));
  return row?.status;
}

async function kindsToldTo(userId: string): Promise<string[]> {
  const rows = await core()
    .select({ kind: notifications.kind })
    .from(notifications)
    .where(eq(notifications.userId, userId));
  return rows.map((row) => row.kind);
}

/**
A kit reported once and approved at `at`, its report filed before.
*/
async function approvedAt(at: number): Promise<string> {
  const { entryId } = await sharedKit();
  await report(entryId);
  const { id } = await rowOf(entryId);
  await resolveReview(id, await makeUser(), "approve");
  await core()
    .update(reports)
    .set({ createdAt: at - 50 })
    .where(eq(reports.subjectId, entryId));
  await core()
    .update(reviewQueue)
    .set({ openedAt: at - 50, approvedAt: at, resolvedAt: at })
    .where(eq(reviewQueue.id, id));
  return entryId;
}

const sweep = () => reconcileUnhiddenReports(oweInCoreWhere, noPurge);

beforeEach(async () => {
  await resetSafetyTables();
  await core().delete(outbox);
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.set(env, "MODERATION_THRESHOLDS", THRESHOLDS);
  if (ADMINS === undefined) Reflect.deleteProperty(env, "ADMIN_USER_IDS");
  else Reflect.set(env, "ADMIN_USER_IDS", ADMINS);
});

describe("a report under its subject's bar", () => {
  it("queues the subject for a person and hides nothing", async () => {
    const { author, entryId } = await sharedKit();
    const before = nowSeconds();

    const { result } = await report(entryId);

    expect(bar()).toBeGreaterThan(1);
    expect(result).toStrictEqual({
      status: "filed",
      reporterCount: 1,
      hiddenPendingReview: false,
    });
    const row = await rowOf(entryId);
    expect(row).toMatchObject({ source: "reports", status: "pending" });
    expect(row.openedAt).toBeGreaterThanOrEqual(before);
    expect(row.openedAt).toBeLessThanOrEqual(nowSeconds());
    expect(await statusOf(entryId)).toBe("ok");
    expect(await kindsToldTo(author)).toStrictEqual([]);
  });

  it("is one waiting on Today and in the digest, and not a photo of the screener's", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);

    expect(await todayCounts()).toMatchObject({
      waiting: 1,
      screenerUnfinished: 0,
    });
  });

  it("adds no second row, and leaves the first as it was, when another runner reports it", async () => {
    barOfThree();
    const { entryId } = await sharedKit();
    await report(entryId);
    await core().update(reviewQueue).set({ openedAt: 7, status: "reviewing" });
    const first = await rowOf(entryId);

    const { result } = await report(entryId);

    expect(result).toMatchObject({ reporterCount: 2 });
    expect(await rowOf(entryId)).toStrictEqual(first);
  });

  it("hides at the bar, as before, as an opening of that hour's", async () => {
    const { entryId } = await sharedKit();
    for (let n = 1; n < bar(); n += 1) await report(entryId);
    await core().update(reviewQueue).set({ openedAt: 7 });
    expect(await statusOf(entryId)).toBe("ok");
    const before = nowSeconds();

    const { result } = await report(entryId);

    expect(result).toMatchObject({ hiddenPendingReview: true });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
    const row = await rowOf(entryId);
    expect(row.hid).toBe(1);
    expect(row.openedAt).toBeGreaterThanOrEqual(before);
  });

  it("opens a new decision for a page read before a report that hides at once", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    await core().update(reviewQueue).set({ openedAt: 7 });

    await report(entryId, "intimate");

    const row = await rowOf(entryId);
    expect(row.hid).toBe(2);
    expect(row.openedAt).not.toBe(7);
  });

  it("tells its reporter an Approve left it up, and its author nothing, who was never told of it", async () => {
    const { author, entryId } = await sharedKit();
    const { reporterId } = await report(entryId);
    const { id } = await rowOf(entryId);

    expect(await resolveReview(id, await makeUser(), "approve")).toBe(
      "resolved",
    );

    expect(await kindsToldTo(reporterId)).toStrictEqual(["report_kept"]);
    expect(await kindsToldTo(author)).toStrictEqual([]);
  });

  it("is no hold: a burst's release neither counts it nor approves it", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    const since = nowSeconds() - 60;

    expect(await waitingHoldsSince(since)).toStrictEqual([]);
    expect(
      await releaseHolds("reports", since, await makeUser()),
    ).toStrictEqual({ released: 0, hasMore: false });
    expect(await rowOf(entryId)).toMatchObject({ status: "pending" });
  });

  it("opens the row again after an Approve, still hiding nothing", async () => {
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);

    await report(entryId);

    const row = await rowOf(entryId);
    expect(row).toMatchObject({ source: "reports", status: "pending" });
    expect(row.openedAt).toBeGreaterThan(at);
    expect(await statusOf(entryId)).toBe("ok");
  });

  it("leaves a row another check opened as it is", async () => {
    const { entryId } = await sharedKit();
    await core().insert(reviewQueue).values({
      id: newUlid(),
      subjectType: "entry",
      subjectId: entryId,
      source: "classifier",
      status: "pending",
      createdAt: 5,
      openedAt: 5,
    });
    const first = await rowOf(entryId);

    await report(entryId);

    expect(await rowOf(entryId)).toStrictEqual(first);
  });

  it("queues nothing for a report that did not land", async () => {
    const { entryId } = await sharedKit();
    const gap = beforeNextWriteBatch(() =>
      core().delete(outfitEntries).where(eq(outfitEntries.id, entryId)),
    );

    const { result } = await report(entryId);

    expect(gap.fired()).toBe(true);
    expect(result).toStrictEqual({ status: "not_found" });
    expect(await rowsOf(entryId)).toStrictEqual([]);
  });
});

type Subject = Readonly<{
  subjectType: "entry" | "photo" | "profile" | "product";
  subjectId: string;
}>;

/**
A report on any subject, filed at `createdAt`: who filed it.
*/
async function filedAt(subject: Subject, createdAt: number): Promise<string> {
  const reporterId = await makeUser();
  await core()
    .insert(reports)
    .values({
      id: newUlid(),
      reporterId,
      ...subject,
      reason: "spam",
      createdAt,
    });
  return reporterId;
}

const UNDER_THE_BAR = { source: "reports", hid: 3 } as const;

/**
A row waiting since `openedAt`, as a report under the bar opened it.
*/
async function waitingSince(
  subject: Subject,
  openedAt: number,
  opening: Readonly<{
    source: "reports" | "classifier";
    hid?: number;
  }> = UNDER_THE_BAR,
): Promise<string> {
  const id = newUlid();
  await core()
    .insert(reviewQueue)
    .values({
      id,
      ...subject,
      ...opening,
      status: "pending",
      createdAt: openedAt,
      openedAt,
    });
  return id;
}

async function queueRowOf(id: string) {
  const [row] = await core()
    .select({
      source: reviewQueue.source,
      status: reviewQueue.status,
      openedAt: reviewQueue.openedAt,
      hid: reviewQueue.hid,
    })
    .from(reviewQueue)
    .where(eq(reviewQueue.id, id));
  return row;
}

/**
A kit reported before the page was read and again after it, under its bar.
*/
async function reportedAgain() {
  const { author, entryId } = await sharedKit();
  const subject: Subject = { subjectType: "entry", subjectId: entryId };
  const now = nowSeconds();
  const early = await filedAt(subject, now - 100);
  const id = await waitingSince(subject, now - 100);
  const late = await filedAt(subject, now - 10);
  const shown = {
    openedAt: now - 100,
    source: "reports",
    readAt: now - 50,
  } as const;
  return { author, entryId, id, early, late, now, shown };
}

describe("a report filed after the page a decision was made on", () => {
  it("is put in front of a person by the Approve that did not read it, which still lands", async () => {
    barOfThree();
    const kit = await reportedAgain();

    expect(
      await resolveReview(kit.id, await makeUser(), "approve", kit.shown),
    ).toBe("resolved");

    expect(await queueRowOf(kit.id)).toStrictEqual({
      source: "reports",
      status: "pending",
      openedAt: kit.now - 10,
      hid: 3,
    });
    expect(await statusOf(kit.entryId)).toBe("ok");
    expect(await kindsToldTo(kit.early)).toStrictEqual(["report_kept"]);
    expect(await kindsToldTo(kit.late)).toStrictEqual([]);
    expect(await kindsToldTo(kit.author)).toStrictEqual([]);
  });

  it("is answered by the next Approve, which leaves nothing waiting", async () => {
    barOfThree();
    const kit = await reportedAgain();
    const reviewer = await makeUser();
    await resolveReview(kit.id, reviewer, "approve", kit.shown);

    await resolveReview(kit.id, reviewer, "approve", {
      openedAt: kit.now - 10,
      source: "reports",
      readAt: kit.now - 10,
    });

    expect(await queueRowOf(kit.id)).toMatchObject({ status: "approved" });
    expect(await kindsToldTo(kit.late)).toStrictEqual(["report_kept"]);
  });

  it("waits too when it reached the bar and its Worker stopped before the hide", async () => {
    expect(bar()).toBe(2);
    const kit = await reportedAgain();

    await resolveReview(kit.id, await makeUser(), "approve", kit.shown);

    expect(await queueRowOf(kit.id)).toMatchObject({
      status: "pending",
      hid: 3,
    });
    // One report since the Approve is under the bar, so nothing hides it.
    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
    expect(await statusOf(kit.entryId)).toBe("ok");
  });

  it("opens nothing again for a decision another got to first", async () => {
    barOfThree();
    const kit = await reportedAgain();
    const gap = beforeNextWriteBatch(() =>
      core()
        .update(reviewQueue)
        .set({ status: "approved", resolvedBy: "op-two", resolvedAt: 7 })
        .where(eq(reviewQueue.id, kit.id)),
    );

    expect(
      await resolveReview(kit.id, await makeUser(), "approve", kit.shown),
    ).toBe("already_resolved");

    expect(gap.fired()).toBe(true);
    expect(await queueRowOf(kit.id)).toMatchObject({ status: "approved" });
  });

  it("is not another subject's", async () => {
    const now = nowSeconds();
    const { entryId } = await sharedKit();
    const subject: Subject = { subjectType: "entry", subjectId: entryId };
    await filedAt(subject, now - 100);
    const id = await waitingSince(subject, now - 100);
    await filedAt({ ...subject, subjectType: "photo" }, now - 10);
    await filedAt({ ...subject, subjectId: newUlid() }, now - 10);

    await resolveReview(id, await makeUser(), "approve", {
      openedAt: now - 100,
      source: "reports",
      readAt: now - 50,
    });

    expect(await queueRowOf(id)).toMatchObject({ status: "approved" });
  });

  it("waits after a Remove of a profile, which changes nothing about it, and not of a product, which hides it", async () => {
    const now = nowSeconds();
    const after = async (subjectType: "profile" | "product") => {
      const subject: Subject = { subjectType, subjectId: await makeUser() };
      await filedAt(subject, now - 100);
      const id = await waitingSince(subject, now - 100);
      await filedAt(subject, now - 10);
      await resolveReview(id, await makeUser(), "remove", {
        openedAt: now - 100,
        source: "reports",
        readAt: now - 50,
      });
      const row = await queueRowOf(id);
      return row?.status;
    };

    expect(await after("profile")).toBe("pending");
    expect(await after("product")).toBe("removed");
  });
});

/**
A photo on a shared kit, as the screener left it.
*/
async function photoAs(
  screenStatus: "pass" | "hidden_pending_review",
): Promise<Subject> {
  const { entryId } = await sharedKit();
  const subjectId = newUlid();
  await core()
    .insert(entryPhotos)
    .values({
      id: subjectId,
      entryId,
      photoKey: `entries/${subjectId}`,
      position: 0,
      screenStatus,
    });
  return { subjectType: "photo", subjectId };
}

async function screenOf(photo: Subject): Promise<string | undefined> {
  const [row] = await core()
    .select({ screenStatus: entryPhotos.screenStatus })
    .from(entryPhotos)
    .where(eq(entryPhotos.id, photo.subjectId));
  return row?.screenStatus;
}

describe("a photo a report under the bar put in Review", () => {
  it("stays public when a person approves it", async () => {
    const photo = await photoAs("pass");
    const reporterId = await makeUser();
    await fileReport(
      { reporterId, ...photo, reason: "spam" },
      oweInCore,
      noPurge,
    );
    const [row] = await core().select().from(reviewQueue);
    expect(row).toMatchObject({ subjectType: "photo", hid: 3 });

    expect(
      await resolveReview(row?.id ?? "", await makeUser(), "approve"),
    ).toBe("resolved");

    expect(await screenOf(photo)).toBe("pass");
  });

  it("goes back to be screened when something else hid it meanwhile", async () => {
    const photo = await photoAs("hidden_pending_review");
    const id = await waitingSince(photo, nowSeconds());

    await resolveReview(id, await makeUser(), "approve");

    expect(await screenOf(photo)).toBe("pending");
  });

  it("is hidden by a Remove", async () => {
    const photo = await photoAs("pass");
    const id = await waitingSince(photo, nowSeconds());

    await resolveReview(id, await makeUser(), "remove");

    expect(await screenOf(photo)).toBe("flagged");
  });

  it("goes back to be screened when enough reports to hide it put it there", async () => {
    const photo = await photoAs("pass");
    const id = await waitingSince(photo, nowSeconds(), {
      source: "reports",
      hid: 0,
    });

    await resolveReview(id, await makeUser(), "approve");

    expect(await screenOf(photo)).toBe("pending");
  });
});

/**
A photo the classifier queued a minute ago, reported at `reportedAt`.
*/
async function queuedAndReported(reportedAt: number) {
  const photo = await photoAs("pass");
  const id = await waitingSince(photo, nowSeconds() - 60, {
    source: "classifier",
  });
  const reporterId = await filedAt(photo, reportedAt);
  return { id, reporterId };
}

describe("a burst's release of a photo a runner has reported", () => {
  it("leaves it for a person, whether the report came before its row or after", async () => {
    const since = nowSeconds() - 600;
    const before = await queuedAndReported(nowSeconds() - 90);
    const after = await queuedAndReported(nowSeconds() - 30);

    expect(await waitingHoldsSince(since)).toStrictEqual([]);
    expect(
      await releaseHolds("classifier", since, await makeUser()),
    ).toStrictEqual({ released: 0, hasMore: false });
    for (const { id, reporterId } of [before, after]) {
      expect(await queueRowOf(id)).toMatchObject({ status: "pending" });
      expect(await kindsToldTo(reporterId)).toStrictEqual([]);
    }
  });

  it("leaves one reported since the release read it", async () => {
    const { id } = await queuedAndReported(nowSeconds());

    expect(await releaseReview(id, await makeUser())).toBe("already_resolved");

    expect(await queueRowOf(id)).toMatchObject({ status: "pending" });
  });

  it("takes one whose reports a person has answered", async () => {
    const reportedAt = nowSeconds() - 90;
    const { id } = await queuedAndReported(reportedAt);
    await core()
      .update(reviewQueue)
      .set({ approvedAt: reportedAt })
      .where(eq(reviewQueue.id, id));

    expect(
      await releaseHolds("classifier", nowSeconds() - 600, await makeUser()),
    ).toStrictEqual({ released: 1, hasMore: false });
  });
});

async function released() {
  return releaseHolds("classifier", nowSeconds() - 600, "op");
}

async function heldByTheClassifier() {
  const photo = await photoAs("pass");
  const id = await waitingSince(photo, nowSeconds() - 60, {
    source: "classifier",
  });
  return { photo, id };
}

/**
Where a row stands, who holds or decided it, and whether it is claimed.
*/
async function claimOf(id: string) {
  const [row] = await core()
    .select({
      status: reviewQueue.status,
      by: reviewQueue.resolvedBy,
      claimedAt: reviewQueue.claimedAt,
    })
    .from(reviewQueue)
    .where(eq(reviewQueue.id, id));
  return {
    status: row?.status,
    by: row?.by ?? "nobody",
    isClaimed: typeof row?.claimedAt === "number",
  };
}

const UNCLAIMED = { status: "pending", by: "nobody", isClaimed: false };

describe("a photo reported while a release is approving it", () => {
  it("still waits for a person, when the report came before the claim", async () => {
    const { photo, id } = await heldByTheClassifier();
    const gap = beforeNextWrite(() => filedAt(photo, nowSeconds()));

    expect(await released()).toStrictEqual({ released: 0, hasMore: false });

    expect(gap.fired()).toBe(true);
    expect(await claimOf(id)).toStrictEqual(UNCLAIMED);
  });

  it("still waits for a person, when the report came after the claim", async () => {
    const { photo, id } = await heldByTheClassifier();
    const gap = beforeNextWriteBatch(() => filedAt(photo, nowSeconds()));

    expect(await released()).toStrictEqual({ released: 0, hasMore: false });

    expect(gap.fired()).toBe(true);
    expect(await claimOf(id)).toStrictEqual(UNCLAIMED);
  });

  it.each([
    { status: "approved", resolvedBy: "op" },
    { status: "reviewing", resolvedBy: "another" },
  ] as const)(
    "is left as it is once it is $status by $resolvedBy",
    async (taken) => {
      const { photo, id } = await heldByTheClassifier();
      const gap = beforeNextWriteBatch(async () => {
        await filedAt(photo, nowSeconds());
        await core()
          .update(reviewQueue)
          .set(taken)
          .where(eq(reviewQueue.id, id));
      });

      expect(await released()).toStrictEqual({ released: 0, hasMore: false });

      expect(gap.fired()).toBe(true);
      expect(await claimOf(id)).toMatchObject({
        status: taken.status,
        by: taken.resolvedBy,
      });
    },
  );
});

/**
 * A report that reaches its subject's bar, whose Worker stops as it is
 * about to hide: the report has landed, and the hide has not.
 */
async function reportThatStopsBeforeItsHide(
  subject: Subject,
  reason: ReportReason,
): Promise<void> {
  const gap = beforeWriteBatch(2, () =>
    Promise.reject(new Error("the Worker stopped")),
  );
  const reporterId = await makeUser();
  await expect(
    fileReport({ reporterId, ...subject, reason }, oweInCore, noPurge),
  ).rejects.toThrow("the Worker stopped");
  expect(gap.fired()).toBe(true);
  vi.restoreAllMocks();
}

describe("a report at its subject's bar whose Worker stops before the hide", () => {
  it("waits for a person about a runner whose row a Rename or Remove settled", async () => {
    const profile = {
      subjectType: "profile",
      subjectId: await makeVerifiedUser(),
    } as const;
    const id = await waitingSince(profile, nowSeconds() - 100);
    await core()
      .update(reviewQueue)
      .set({ status: "removed", resolvedAt: nowSeconds() - 50 })
      .where(eq(reviewQueue.id, id));

    await reportThatStopsBeforeItsHide(profile, "impersonation");

    expect(await queueRowOf(id)).toMatchObject({ status: "pending", hid: 3 });
    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });
    expect(await queueRowOf(id)).toMatchObject({ status: "pending", hid: 1 });
  });

  it("waits, and the sweep hides it, after a burst's release of the reports before it", async () => {
    const { entryId } = await sharedKit();
    const kit = { subjectType: "entry", subjectId: entryId } as const;
    for (let n = 0; n < bar(); n += 1) await filedAt(kit, nowSeconds() - 100);
    const id = await waitingSince(kit, nowSeconds() - 100, {
      source: "reports",
      hid: 1,
    });
    await core()
      .update(reviewQueue)
      .set({ status: "approved", resolvedAt: nowSeconds() - 50 })
      .where(eq(reviewQueue.id, id));

    await reportThatStopsBeforeItsHide(kit, "spam");

    expect(await queueRowOf(id)).toMatchObject({ status: "pending", hid: 3 });
    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
  });

  it("waits when it came in the second of the Approve before it", async () => {
    const { entryId } = await sharedKit();
    const kit = { subjectType: "entry", subjectId: entryId } as const;
    const id = await waitingSince(kit, nowSeconds() - 100);
    // Never earlier than the report, however slowly this runs.
    const approved = nowSeconds() + 60;
    await core()
      .update(reviewQueue)
      .set({
        status: "approved",
        approvedAt: nowSeconds() - 20,
        resolvedAt: approved,
      })
      .where(eq(reviewQueue.id, id));

    await reportThatStopsBeforeItsHide(kit, "intimate");

    expect(await queueRowOf(id)).toMatchObject({ status: "pending", hid: 3 });
    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
  });
});

describe("how long Today says a subject has waited", () => {
  it("counts from when it last went in front of a person", async () => {
    const { entryId } = await sharedKit();
    const id = await waitingSince(
      { subjectType: "entry", subjectId: entryId },
      5000,
    );
    await core()
      .update(reviewQueue)
      .set({ createdAt: 100 })
      .where(eq(reviewQueue.id, id));

    expect(await todayCounts()).toMatchObject({ oldestWaitingAt: 5000 });
  });
});

describe("the hourly sweep over a subject already in the queue", () => {
  it("leaves one under its bar alone", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    const row = await rowOf(entryId);

    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
    expect(await rowOf(entryId)).toStrictEqual(row);
  });

  it("hides one whose last report stopped before its hide", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    for (let n = 1; n < bar(); n += 1) {
      await reportThatStopped(entryId, nowSeconds());
    }

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
    expect(await rowOf(entryId)).toMatchObject({ status: "pending", hid: 1 });
    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
  });

  it("does not come back for one the report breaker only queued", async () => {
    await opened("reports", REPORT_HIDES_FLOOR, nowSeconds());
    const { entryId } = await sharedKit();
    for (let n = 0; n < bar(); n += 1) await report(entryId);
    expect(await statusOf(entryId)).toBe("ok");
    expect(await rowOf(entryId)).toMatchObject({ hid: 0 });

    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
  });

  it("counts only the reports since an Approve once a report opened the row again", async () => {
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    await report(entryId);
    for (let n = 2; n < bar(); n += 1) {
      await reportThatStopped(entryId, nowSeconds());
    }

    // With the one the Approve answered, they would number the bar.
    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
    expect(await statusOf(entryId)).toBe("ok");
  });

  it("opens an approved one again when enough reports since the Approve stopped before their hide", async () => {
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    for (let n = 1; n < bar(); n += 1) {
      await reportThatStopped(entryId, at + 1);
    }
    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });

    await reportThatStopped(entryId, at + 1);

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
    expect(await rowOf(entryId)).toMatchObject({ status: "pending" });
  });

  it("leaves an approved one alone for reports in the Approve's own second", async () => {
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    for (let n = 0; n < bar(); n += 1) await reportThatStopped(entryId, at);

    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });
    expect(await statusOf(entryId)).toBe("ok");
  });

  it("alerts the operators for an approved one reported as intimate since, due from that report", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    await reportThatStopped(entryId, at + 1, "intimate");

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });

    const owed = await core()
      .select({ dedupeKey: outbox.dedupeKey, payload: outbox.payload })
      .from(outbox)
      .where(eq(outbox.kind, "operator_email"));
    expect(owed).toHaveLength(1);
    expect(owed[0]?.dedupeKey).toBe(`removal_due:entry:${entryId}:op-one`);
    expect(owed[0]?.payload).toContain(
      `"dueAt":${String(at + 1 + 48 * 60 * 60)}`,
    );
  });

  it("leaves one a person approves as the sweep runs", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    for (let n = 1; n < bar(); n += 1) {
      await reportThatStopped(entryId, nowSeconds());
    }
    const { id } = await rowOf(entryId);
    const gap = beforeNextWriteBatch(() =>
      core()
        .update(reviewQueue)
        .set({
          status: "approved",
          approvedAt: nowSeconds() + 1,
          resolvedAt: nowSeconds() + 1,
        })
        .where(eq(reviewQueue.id, id)),
    );

    await sweep();

    expect(gap.fired()).toBe(true);
    expect(await statusOf(entryId)).toBe("ok");
    expect(await rowOf(entryId)).toMatchObject({ status: "approved" });
  });

  it("alerts nobody, and counts no hide, for an intimate one a person approves as the sweep runs", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    await reportThatStopped(entryId, at + 1, "intimate");
    const purge = vi.fn();
    const gap = beforeNextWriteBatch(() =>
      core()
        .update(reviewQueue)
        .set({ approvedAt: at + 2, resolvedAt: at + 2 })
        .where(eq(reviewQueue.subjectId, entryId)),
    );

    expect(await reconcileUnhiddenReports(oweInCoreWhere, purge)).toStrictEqual(
      {
        found: 1,
        hidden: 0,
      },
    );

    expect(gap.fired()).toBe(true);
    expect(await core().select().from(outbox)).toStrictEqual([]);
    expect(purge).not.toHaveBeenCalled();
    expect(await statusOf(entryId)).toBe("ok");
  });

  it("does not come back each hour for reports an Approve answered, on a row a late one opened", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const at = nowSeconds() - 100;
    const entryId = await approvedAt(at);
    await reportThatStopped(entryId, at - 1, "intimate");
    await core()
      .update(reviewQueue)
      .set({ status: "pending", hid: 3, openedAt: at - 1 })
      .where(eq(reviewQueue.subjectId, entryId));

    expect(await sweep()).toStrictEqual({ found: 0, hidden: 0 });

    expect(await core().select().from(outbox)).toStrictEqual([]);
    expect(await rowOf(entryId)).toMatchObject({ status: "pending", hid: 3 });
    expect(await statusOf(entryId)).toBe("ok");
  });
});

describe("a report of an intimate image on a kit already in the queue", () => {
  it("owes the alert the one before it never did, due from that one", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const { entryId } = await sharedKit();
    await report(entryId);
    const stopped = nowSeconds() - 30;
    await reportThatStopped(entryId, stopped, "intimate");

    await report(entryId, "intimate");

    const owed = await core()
      .select({ payload: outbox.payload })
      .from(outbox)
      .where(eq(outbox.kind, "operator_email"));
    expect(owed).toHaveLength(1);
    expect(owed[0]?.payload).toContain(
      `"dueAt":${String(stopped + 48 * 60 * 60)}`,
    );
  });

  it("says in the alert whether the image is hidden", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const reporterId = await makeUser();
    const answers: unknown[] = [];
    // The day's hides at once, then one past them, which only queues.
    for (let n = 0; n < 4; n += 1) {
      const { entryId } = await sharedKit();
      const result = await fileReport(
        {
          reporterId,
          subjectType: "entry",
          subjectId: entryId,
          reason: "intimate",
        },
        oweInCore,
        noPurge,
      );
      const [alert] = await core()
        .select({ payload: outbox.payload })
        .from(outbox)
        .where(eq(outbox.dedupeKey, `removal_due:entry:${entryId}:op-one`));
      answers.push([
        "hiddenPendingReview" in result && result.hiddenPendingReview,
        alert?.payload.includes(
          `"isHidden":${String("hiddenPendingReview" in result && result.hiddenPendingReview)}`,
        ),
      ]);
    }
    expect(answers).toStrictEqual([
      [true, true],
      [true, true],
      [true, true],
      [false, true],
    ]);
  });

  it("says the image is hidden when something else already hid it", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const reporterId = await makeUser();
    const file = (subject: Subject) =>
      fileReport(
        { reporterId, ...subject, reason: "intimate" },
        oweInCore,
        noPurge,
      );
    // The day's hides at once, so the ones after it only queue.
    for (let n = 0; n < 3; n += 1) {
      const { entryId } = await sharedKit();
      await file({ subjectType: "entry", subjectId: entryId });
    }
    const { entryId } = await sharedKit();
    await core()
      .update(outfitEntries)
      .set({ moderationStatus: "hidden_pending_review" })
      .where(eq(outfitEntries.id, entryId));
    const kit: Subject = { subjectType: "entry", subjectId: entryId };
    const photo = await photoAs("hidden_pending_review");
    const shown = await photoAs("pass");
    await core().delete(outbox);

    const said: unknown[] = [];
    for (const subject of [kit, photo, shown]) {
      const filed = await file(subject);
      const [alert] = await core()
        .select({ payload: outbox.payload })
        .from(outbox)
        .where(
          eq(
            outbox.dedupeKey,
            `removal_due:${subject.subjectType}:${subject.subjectId}:op-one`,
          ),
        );
      said.push([filed.status, alert?.payload.includes('"isHidden":true')]);
    }

    expect(said).toStrictEqual([
      ["filed", true],
      ["filed", true],
      ["filed", false],
    ]);
  });
});

/**
A kit whose intimate report stopped before its hide, filed at `at`.
*/
async function stoppedAt(at: number) {
  const { author, entryId } = await sharedKit();
  await reportThatStopped(entryId, at, "intimate");
  const id = await waitingSince(
    { subjectType: "entry", subjectId: entryId },
    at,
  );
  return { author, entryId, id };
}

async function nothingHidden(author: string, entryId: string) {
  expect(await statusOf(entryId)).toBe("ok");
  expect(await kindsToldTo(author)).toStrictEqual([]);
  expect(await core().select().from(outbox)).toStrictEqual([]);
}

/**
An intimate report whose row a person decides as `decided` before its hide.
*/
async function decidedBeforeItsHide(
  decided: (filedAtS: number) => Partial<typeof reviewQueue.$inferInsert>,
) {
  const { author, entryId } = await sharedKit();
  const gap = beforeWriteBatch(2, async () => {
    const [row] = await core()
      .select({ createdAt: reports.createdAt })
      .from(reports);
    await core()
      .update(reviewQueue)
      .set(decided(row?.createdAt ?? 0));
  });
  await report(entryId, "intimate");
  expect(gap.fired()).toBe(true);
  return { author, entryId };
}

describe("a hide whose Review row is decided just before it", () => {
  beforeEach(() => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
  });

  it("opens no removed row again, from the sweep", async () => {
    const { author, entryId, id } = await stoppedAt(nowSeconds() - 100);
    const gap = beforeNextWriteBatch(() =>
      core()
        .update(reviewQueue)
        .set({ status: "removed", resolvedAt: nowSeconds() }),
    );

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 0 });

    expect(gap.fired()).toBe(true);
    expect(await queueRowOf(id)).toMatchObject({ status: "removed", hid: 3 });
    await nothingHidden(author, entryId);
  });

  it("leaves an Approve made in the report's own second", async () => {
    const at = nowSeconds() - 100;
    const { author, entryId, id } = await stoppedAt(at);
    const gap = beforeNextWriteBatch(() =>
      core()
        .update(reviewQueue)
        .set({ status: "approved", approvedAt: at, resolvedAt: at + 10 }),
    );

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 0 });

    expect(gap.fired()).toBe(true);
    expect(await queueRowOf(id)).toMatchObject({ status: "approved" });
    await nothingHidden(author, entryId);
  });

  it("still hides one approved before its latest report, or never queued", async () => {
    const at = nowSeconds() - 100;
    const approved = await stoppedAt(at);
    await core()
      .update(reviewQueue)
      .set({ status: "approved", approvedAt: at - 9, resolvedAt: at - 9 });
    const unqueued = await sharedKit();
    await reportThatStopped(unqueued.entryId, at, "intimate");

    expect(await sweep()).toStrictEqual({ found: 2, hidden: 2 });

    expect(await statusOf(approved.entryId)).toBe("hidden_pending_review");
    expect(await statusOf(unqueued.entryId)).toBe("hidden_pending_review");
  });

  it("opens no removed row again, from the report itself", async () => {
    const { author, entryId } = await sharedKit();
    const gap = beforeWriteBatch(2, () =>
      core()
        .update(reviewQueue)
        .set({ status: "removed", resolvedAt: nowSeconds() }),
    );

    await report(entryId, "intimate");

    expect(gap.fired()).toBe(true);
    expect(await rowOf(entryId)).toMatchObject({ status: "removed" });
    expect(await statusOf(entryId)).toBe("ok");
    expect(await kindsToldTo(author)).toStrictEqual([]);
  });

  it("leaves an Approve made in the report's own second, from the report itself", async () => {
    const { author, entryId } = await decidedBeforeItsHide((at) => ({
      status: "approved",
      approvedAt: at,
      resolvedAt: at,
    }));

    expect(await rowOf(entryId)).toMatchObject({ status: "approved", hid: 3 });
    expect(await statusOf(entryId)).toBe("ok");
    expect(await kindsToldTo(author)).toStrictEqual([]);
  });

  it("leaves an Approve that read the report, though another opened the row again", async () => {
    const { author, entryId } = await decidedBeforeItsHide((at) => ({
      approvedAt: at + 1,
    }));

    expect(await rowOf(entryId)).toMatchObject({ status: "pending", hid: 3 });
    expect(await statusOf(entryId)).toBe("ok");
    expect(await kindsToldTo(author)).toStrictEqual([]);
  });

  it("still hides after an Approve that did not read the report", async () => {
    const { entryId } = await decidedBeforeItsHide((at) => ({
      approvedAt: at - 1,
    }));

    expect(await rowOf(entryId)).toMatchObject({ status: "pending", hid: 2 });
    expect(await statusOf(entryId)).toBe("hidden_pending_review");
  });
});

describe("a report that lands just after an Approve made a second later", () => {
  it("is filed as after it, so the sweep finishes the hide its Worker did not", async () => {
    const { entryId } = await sharedKit();
    await report(entryId);
    const approvedAtS = nowSeconds() + 5;
    let sent = 0;
    beforeEachWriteBatch(async () => {
      sent += 1;
      if (sent === 2) throw new Error("the Worker stopped");
      await core().update(reviewQueue).set({
        status: "approved",
        approvedAt: approvedAtS,
        resolvedAt: approvedAtS,
      });
    });
    await expect(report(entryId, "intimate")).rejects.toThrow(
      "the Worker stopped",
    );
    vi.restoreAllMocks();
    expect(await rowOf(entryId)).toMatchObject({
      status: "pending",
      hid: 3,
      openedAt: approvedAtS,
    });

    expect(await sweep()).toStrictEqual({ found: 1, hidden: 1 });

    expect(await statusOf(entryId)).toBe("hidden_pending_review");
  });
});
