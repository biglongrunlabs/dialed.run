import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import {
  accountDeletions,
  blocks,
  entryPhotos,
  notifications,
  outbox,
  outfitEntries,
  products,
  rateLimits,
  reports,
  reviewQueue,
  userProfiles,
} from "../../src/db/schema-core";
import { env } from "../../src/env";
import type { ReportReason } from "../../src/lib/contracts/report-reasons";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import { reconcileUnhiddenReports } from "../../src/modules/safety/reports";
import { resolveReview } from "../../src/modules/safety/review";
import { moderationThresholds } from "../../src/modules/safety/screening";
import { reportersToHide } from "../../src/modules/safety/screening/thresholds";
import {
  AT_ONCE_HIDES_PER_DAY,
  REMOVAL_DUE_SECONDS,
  REPORTS_PER_DAY,
} from "../../src/modules/safety/rules/contracts";
import { claimForReview } from "../../src/modules/safety/review/review";
import { fileReport } from "../../src/modules/safety/reports/reports";
import type { FileReportInput } from "../../src/modules/safety/reports/reports";

import { beforeNextWriteBatch, beforeWriteBatch } from "../before-write-batch";
import { noPurge } from "../purge-spy";
import { oweInCore, oweInCoreWhere } from "../queue-fakes";
import {
  makeEntry,
  makeProduct,
  makeRun,
  makeUser,
  makeVerifiedUser,
  resetSafetyTables,
} from "./helpers";

/**
 * Design 232: a report names something its reporter can see, a reporter
 * files a bounded number a day, and a repeat changes nothing.
 */
const DAY_S = 24 * 60 * 60;
const ADMINS = env.ADMIN_USER_IDS;

function core() {
  return drizzle(env.DIALED_CORE);
}

async function kit(
  audience: "private" | "runners" = "runners",
  author?: string,
): Promise<string> {
  const userId = author ?? (await makeUser());
  const runId = await makeRun({ userId });
  return makeEntry({ userId, runId, audience });
}

async function photoOn(entryId: string): Promise<string> {
  const id = newUlid();
  await core()
    .insert(entryPhotos)
    .values({
      id,
      entryId,
      photoKey: `entries/x/${entryId}/${id}.jpg`,
      position: 0,
      screenStatus: "pass",
    });
  return id;
}

async function statusOf(entryId: string): Promise<string | undefined> {
  const [row] = await core()
    .select({ status: outfitEntries.moderationStatus })
    .from(outfitEntries)
    .where(eq(outfitEntries.id, entryId));
  return row?.status;
}

async function queueRowOf(subjectId: string) {
  const [row] = await core()
    .select({ status: reviewQueue.status, hid: reviewQueue.hid })
    .from(reviewQueue)
    .where(eq(reviewQueue.subjectId, subjectId));
  return row;
}

function report(input: FileReportInput) {
  return fileReport(input, oweInCore, noPurge);
}

/**
A count already standing for `reporterId`, as if filed `ago` seconds back.
*/
async function standing(
  kind: "report-runner" | "report-at-once",
  reporterId: string,
  count: number,
  ago: number,
): Promise<void> {
  await core()
    .insert(rateLimits)
    .values({
      kind,
      subject: reporterId,
      windowStartedAt: nowSeconds() - ago,
      count,
    });
}

beforeEach(async () => {
  await resetSafetyTables();
  await core().delete(outbox);
  await core().delete(rateLimits);
  await core().delete(notifications);
});

afterEach(() => {
  if (ADMINS === undefined) Reflect.deleteProperty(env, "ADMIN_USER_IDS");
  else Reflect.set(env, "ADMIN_USER_IDS", ADMINS);
});

describe("what a report may name (design 232)", () => {
  it("files nothing, queues nothing and owes nothing for an id that names no kit", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const reporter = await makeUser();
    const nothing = newUlid();

    const result = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: nothing,
      reason: "intimate",
    });

    expect(result).toStrictEqual({ status: "not_found" });
    expect(await core().select().from(reports)).toStrictEqual([]);
    expect(await core().select().from(reviewQueue)).toStrictEqual([]);
    expect(await core().select().from(outbox)).toStrictEqual([]);
    // Not counted against the reporter either.
    expect(await core().select().from(rateLimits)).toStrictEqual([]);
  });

  it("refuses another runner's private kit and its photo", async () => {
    const privateKit = await kit("private");
    const photo = await photoOn(privateKit);
    const reporter = await makeUser();

    const onKit = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: privateKit,
      reason: "intimate",
    });
    const onPhoto = await report({
      reporterId: reporter,
      subjectType: "photo",
      subjectId: photo,
      reason: "intimate",
    });

    expect(onKit).toStrictEqual({ status: "not_found" });
    expect(onPhoto).toStrictEqual({ status: "not_found" });
    expect(await statusOf(privateKit)).toBe("ok");
  });

  it("refuses a photo id that names no photo", async () => {
    await photoOn(await kit());

    const result = await report({
      reporterId: await makeUser(),
      subjectType: "photo",
      subjectId: newUlid(),
      reason: "intimate",
    });

    expect(result).toStrictEqual({ status: "not_found" });
    expect(await core().select().from(reports)).toStrictEqual([]);
  });

  it.each(["private", "runners"] as const)(
    "refuses the reporter's own %s kit and its photo, filing, queuing and counting nothing",
    async (audience) => {
      const author = await makeUser();
      const ownKit = await kit(audience, author);
      const photo = await photoOn(ownKit);

      const onKit = await report({
        reporterId: author,
        subjectType: "entry",
        subjectId: ownKit,
        reason: "intimate",
      });
      const onPhoto = await report({
        reporterId: author,
        subjectType: "photo",
        subjectId: photo,
        reason: "intimate",
      });

      expect(onKit).toStrictEqual({ status: "not_found" });
      expect(onPhoto).toStrictEqual({ status: "not_found" });
      expect(await core().select().from(reports)).toStrictEqual([]);
      expect(await core().select().from(reviewQueue)).toStrictEqual([]);
      expect(await core().select().from(rateLimits)).toStrictEqual([]);
      expect(await statusOf(ownKit)).toBe("ok");
    },
  );

  it("takes a report of a photo on a shared kit", async () => {
    const photo = await photoOn(await kit());

    const result = await report({
      reporterId: await makeUser(),
      subjectType: "photo",
      subjectId: photo,
      reason: "intimate",
    });

    expect(result).toMatchObject({ status: "filed", reporterCount: 1 });
  });

  it("refuses a profile or a product that does not exist, and takes ones that do", async () => {
    const reporter = await makeUser();

    expect(
      await report({
        reporterId: reporter,
        subjectType: "profile",
        subjectId: newUlid(),
        reason: "offensive",
      }),
    ).toStrictEqual({ status: "not_found" });
    expect(
      await report({
        reporterId: reporter,
        subjectType: "product",
        subjectId: newUlid(),
        reason: "spam",
      }),
    ).toStrictEqual({ status: "not_found" });
    expect(
      await report({
        reporterId: reporter,
        subjectType: "profile",
        subjectId: await makeVerifiedUser(),
        reason: "offensive",
      }),
    ).toMatchObject({ status: "filed" });
    expect(
      await report({
        reporterId: reporter,
        subjectType: "product",
        subjectId: await makeProduct(),
        reason: "spam",
      }),
    ).toMatchObject({ status: "filed" });
  });

  it("refuses a profile the reporter could not see: closed, leaving, unconfirmed or in a block", async () => {
    const reporter = await makeUser();
    const closed = await makeVerifiedUser();
    await core()
      .update(userProfiles)
      .set({ bannedAt: 1 })
      .where(eq(userProfiles.userId, closed));
    const leaving = await makeVerifiedUser();
    await core()
      .insert(accountDeletions)
      .values({ userId: leaving, requestedAt: 1, purgeAfter: 2 });
    const unconfirmed = await makeUser();
    const blockedThem = await makeVerifiedUser();
    const blockedMe = await makeVerifiedUser();
    await core()
      .insert(blocks)
      .values([
        { blockerId: reporter, blockedId: blockedThem, createdAt: 1 },
        { blockerId: blockedMe, blockedId: reporter, createdAt: 1 },
      ]);

    for (const subjectId of [
      closed,
      leaving,
      unconfirmed,
      blockedThem,
      blockedMe,
    ]) {
      expect(
        await report({
          reporterId: reporter,
          subjectType: "profile",
          subjectId,
          reason: "offensive",
        }),
      ).toStrictEqual({ status: "not_found" });
    }
    expect(await core().select().from(reports)).toStrictEqual([]);
  });

  it("still files, queues and alerts on a shared kit already hidden for another reason", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const hiddenKit = await kit();
    await core()
      .update(outfitEntries)
      .set({ moderationStatus: "hidden_pending_review" })
      .where(eq(outfitEntries.id, hiddenKit));

    const result = await report({
      reporterId: await makeUser(),
      subjectType: "entry",
      subjectId: hiddenKit,
      reason: "intimate",
    });

    expect(result).toMatchObject({
      status: "filed",
      hiddenPendingReview: true,
    });
    expect(await queueRowOf(hiddenKit)).toMatchObject({ status: "pending" });
    expect(await core().select().from(outbox)).toHaveLength(1);
  });
});

type Changing = Pick<FileReportInput, "subjectType" | "subjectId"> & {
  /**
  What happens to the subject between the read and the filing.
  */
  readonly change: () => Promise<unknown>;
};

function madePrivate(entryId: string) {
  return core()
    .update(outfitEntries)
    .set({ audience: "private" })
    .where(eq(outfitEntries.id, entryId));
}

const CHANGES: Readonly<
  Record<string, (reporterId: string) => Promise<Changing>>
> = {
  "a kit made private": async () => {
    const subjectId = await kit();
    return {
      subjectType: "entry",
      subjectId,
      change: () => madePrivate(subjectId),
    };
  },
  "a photo whose kit was made private": async () => {
    const entryId = await kit();
    return {
      subjectType: "photo",
      subjectId: await photoOn(entryId),
      change: () => madePrivate(entryId),
    };
  },
  "a runner who blocked the reporter": async (reporterId) => {
    const subjectId = await makeVerifiedUser();
    return {
      subjectType: "profile",
      subjectId,
      change: () =>
        core().insert(blocks).values({
          blockerId: subjectId,
          blockedId: reporterId,
          createdAt: 1,
        }),
    };
  },
  "a product that is gone": async () => {
    const subjectId = await makeProduct();
    return {
      subjectType: "product",
      subjectId,
      change: () => core().delete(products).where(eq(products.id, subjectId)),
    };
  },
};

describe("a report lands only while its subject may still be reported", () => {
  it.each(Object.entries(CHANGES))(
    "files nothing for %s since the read, and answers as the read now would",
    async (_label, make) => {
      Reflect.set(env, "ADMIN_USER_IDS", "op-one");
      const reporterId = await makeUser();
      const { subjectType, subjectId, change } = await make(reporterId);
      onTestFinished(() => {
        vi.restoreAllMocks();
      });
      const changed = beforeNextWriteBatch(change);

      // A reason that would hide at once, queue and alert, had it landed.
      expect(
        await report({
          reporterId,
          subjectType,
          subjectId,
          reason: "intimate",
        }),
      ).toStrictEqual({ status: "not_found" });

      expect(changed.fired()).toBe(true);
      expect(await core().select().from(reports)).toStrictEqual([]);
      expect(await queueRowOf(subjectId)).toBeUndefined();
      expect(await core().select().from(outbox)).toStrictEqual([]);
    },
  );

  it("files nothing and blocks no one when the box was ticked", async () => {
    const reporterId = await makeUser();
    const subjectId = await makeVerifiedUser();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    // The runner's account is closed as the filing's batch reaches D1.
    const closed = beforeNextWriteBatch(() =>
      core()
        .update(userProfiles)
        .set({ bannedAt: 1 })
        .where(eq(userProfiles.userId, subjectId)),
    );

    expect(
      await report({
        reporterId,
        subjectType: "profile",
        subjectId,
        reason: "harassment",
        alsoBlock: true,
      }),
    ).toStrictEqual({ status: "not_found" });

    expect(closed.fired()).toBe(true);
    expect(await core().select().from(reports)).toStrictEqual([]);
    expect(await core().select().from(blocks)).toStrictEqual([]);
  });

  it("answers a filing that lost to its twin as the repeat it is", async () => {
    const reporterId = await makeUser();
    const subjectId = await kit();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    // The twin's report lands after this filing read none.
    const twin = beforeNextWriteBatch(() =>
      core().insert(reports).values({
        id: newUlid(),
        reporterId,
        subjectType: "entry",
        subjectId,
        reason: "spam",
        createdAt: nowSeconds(),
      }),
    );

    expect(
      await report({
        reporterId,
        subjectType: "entry",
        subjectId,
        reason: "spam",
      }),
    ).toStrictEqual({
      status: "filed",
      reporterCount: 1,
      hiddenPendingReview: false,
    });
    expect(twin.fired()).toBe(true);
    expect(await core().select().from(reports)).toHaveLength(1);
  });
});

describe("a reporter's reports a day (design 232)", () => {
  it("files REPORTS_PER_DAY and refuses the next, writing nothing for it", async () => {
    const reporter = await makeUser();
    await standing("report-runner", reporter, REPORTS_PER_DAY - 1, 60);
    const last = await kit();
    const over = await kit();

    const within = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: last,
      reason: "spam",
    });
    const past = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: over,
      reason: "spam",
    });

    expect(within).toMatchObject({ status: "filed" });
    expect(past).toStrictEqual({ status: "limited" });
    const filed = await core()
      .select({ subjectId: reports.subjectId })
      .from(reports);
    expect(filed).toStrictEqual([{ subjectId: last }]);
  });

  it("alerts the operators on the last report it files, and not on the one it refuses", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const reporter = await makeUser();
    await standing("report-runner", reporter, REPORTS_PER_DAY - 1, 60);
    const last = await kit();
    const over = await kit();

    for (const subjectId of [last, over]) {
      await report({
        reporterId: reporter,
        subjectType: "entry",
        subjectId,
        reason: "intimate",
      });
    }

    const alerts = await core()
      .select({ dedupeKey: outbox.dedupeKey })
      .from(outbox);
    expect(alerts).toStrictEqual([
      { dedupeKey: `removal_due:entry:${last}:op-one` },
    ]);
  });

  it("counts the whole day, and starts over once it is past", async () => {
    const reporter = await makeUser();
    const other = await makeUser();
    await standing("report-runner", reporter, REPORTS_PER_DAY, DAY_S - 60);
    await standing("report-runner", other, REPORTS_PER_DAY, DAY_S + 60);

    const stillToday = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: await kit(),
      reason: "spam",
    });
    const nextDay = await report({
      reporterId: other,
      subjectType: "entry",
      subjectId: await kit(),
      reason: "spam",
    });

    expect(stillToday).toStrictEqual({ status: "limited" });
    expect(nextDay).toMatchObject({ status: "filed" });
  });

  it("files no more than REPORTS_PER_DAY when they arrive at once", async () => {
    const reporter = await makeUser();
    const kits = await Promise.all(
      Array.from({ length: REPORTS_PER_DAY + 3 }, () => kit()),
    );

    const results = await Promise.all(
      kits.map((subjectId) =>
        report({
          reporterId: reporter,
          subjectType: "entry",
          subjectId,
          reason: "spam",
        }),
      ),
    );

    const limited = results.filter((result) => result.status === "limited");
    expect(limited).toHaveLength(3);
    expect(await core().select().from(reports)).toHaveLength(REPORTS_PER_DAY);
  });

  it("hides at once AT_ONCE_HIDES_PER_DAY times, then files and queues with the alert but hides nothing", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    const reporter = await makeUser();
    await standing("report-at-once", reporter, AT_ONCE_HIDES_PER_DAY - 1, 60);
    const last = await kit();
    const over = await kit();

    const within = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: last,
      reason: "intimate",
    });
    const past = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: over,
      reason: "intimate",
    });

    expect(within).toMatchObject({ hiddenPendingReview: true });
    expect(await statusOf(last)).toBe("hidden_pending_review");
    expect(past).toMatchObject({ status: "filed", hiddenPendingReview: false });
    expect(await statusOf(over)).toBe("ok");
    expect(await queueRowOf(over)).toStrictEqual({ status: "pending", hid: 0 });
    const alerts = await core()
      .select({ dedupeKey: outbox.dedupeKey })
      .from(outbox)
      .where(eq(outbox.dedupeKey, `removal_due:entry:${over}:op-one`));
    expect(alerts).toHaveLength(1);
  });

  it("counts a day of hides at once, and starts over once it is past", async () => {
    const reporter = await makeUser();
    const other = await makeUser();
    await standing(
      "report-at-once",
      reporter,
      AT_ONCE_HIDES_PER_DAY,
      DAY_S - 60,
    );
    await standing("report-at-once", other, AT_ONCE_HIDES_PER_DAY, DAY_S + 60);
    const today = await kit();
    const tomorrow = await kit();

    await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: today,
      reason: "intimate",
    });
    await report({
      reporterId: other,
      subjectType: "entry",
      subjectId: tomorrow,
      reason: "intimate",
    });

    expect(await statusOf(today)).toBe("ok");
    expect(await statusOf(tomorrow)).toBe("hidden_pending_review");
  });

  it("leaves another reason's hide to the breaker, not to the at-once count", async () => {
    const reporter = await makeUser();
    await standing("report-at-once", reporter, AT_ONCE_HIDES_PER_DAY, 60);
    const subject = await kit();

    // The test config's bar for `explicit`: as many reporters as it takes.
    let result = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: subject,
      reason: "explicit",
    });
    while (result.status === "filed" && !result.hiddenPendingReview) {
      result = await report({
        reporterId: await makeUser(),
        subjectType: "entry",
        subjectId: subject,
        reason: "explicit",
      });
    }

    expect(await statusOf(subject)).toBe("hidden_pending_review");
  });
});

async function approvedAfterOneReport(reporter: string): Promise<string> {
  const subject = await kit();
  await report({
    reporterId: reporter,
    subjectType: "entry",
    subjectId: subject,
    reason: "intimate",
  });
  const [row] = await core()
    .select({ id: reviewQueue.id })
    .from(reviewQueue)
    .where(eq(reviewQueue.subjectId, subject));
  if (row === undefined) throw new Error("nothing queued");
  const operator = await makeUser();
  await claimForReview(row.id, operator, "reports");
  await resolveReview(row.id, operator, "approve");
  await core().delete(outbox);
  return subject;
}

describe("a repeat of a report (design 232)", () => {
  it("leaves a kit a person approved up, its row decided, and owes nothing", async () => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
    // One second throughout: the report, its Approve and the repeat. A
    // report filed in the Approve's own second still counts, so the one
    // reporter is counted.
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    onTestFinished(() => {
      clock.mockRestore();
    });
    const reporter = await makeUser();
    const subject = await approvedAfterOneReport(reporter);

    const again = await report({
      reporterId: reporter,
      subjectType: "entry",
      subjectId: subject,
      reason: "intimate",
    });

    expect(again).toStrictEqual({
      status: "filed",
      reporterCount: 1,
      hiddenPendingReview: false,
    });
    expect(await statusOf(subject)).toBe("ok");
    expect(await queueRowOf(subject)).toMatchObject({ status: "approved" });
    expect(await core().select().from(outbox)).toStrictEqual([]);
  });

  it("changes nothing when the repeat names another reason that hides nothing at once", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    const [first] = await reportsOn(subjectId);
    const queued = await queueRowOf(subjectId);
    expect(queued).toBeDefined();

    const again = await reportAgain(reporterId, subjectId, "harassment");

    expect(again).toMatchObject({ hiddenPendingReview: false });
    expect(await statusOf(subjectId)).toBe("ok");
    expect(await reportsOn(subjectId)).toStrictEqual([first]);
    expect(await queueRowOf(subjectId)).toStrictEqual(queued);
  });
});

/**
A kit one runner reported as spam, a while ago.
*/
async function reportedAsSpam() {
  const reporterId = await makeUser();
  const subjectId = await kit();
  await report({
    reporterId,
    subjectType: "entry",
    subjectId,
    reason: "spam",
    note: "an advert",
  });
  await core()
    .update(reports)
    .set({ createdAt: nowSeconds() - 1000 })
    .where(eq(reports.subjectId, subjectId));
  return { reporterId, subjectId };
}

function reportAgain(
  reporterId: string,
  subjectId: string,
  reason: ReportReason,
  note?: string,
) {
  return report({
    reporterId,
    subjectType: "entry",
    subjectId,
    reason,
    note,
  });
}

function reportsOn(subjectId: string) {
  return core()
    .select({
      reporterId: reports.reporterId,
      reason: reports.reason,
      note: reports.note,
      createdAt: reports.createdAt,
    })
    .from(reports)
    .where(eq(reports.subjectId, subjectId));
}

/**
The operators' alerts owed, each with when its removal is due.
*/
async function alertsOwed() {
  const owed = await core()
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(eq(outbox.kind, "operator_email"));
  return owed.map(({ payload }) => /"dueAt":(\d+)/.exec(payload)?.[1]);
}

/**
Approves the subject's Review row, as the operator who read it now.
*/
async function approve(subjectId: string): Promise<void> {
  const [row] = await core()
    .select({ id: reviewQueue.id })
    .from(reviewQueue)
    .where(eq(reviewQueue.subjectId, subjectId));
  expect(await resolveReview(row?.id ?? "", "op-one", "approve")).toBe(
    "resolved",
  );
}

describe("a runner's report of an intimate image after their report for another reason", () => {
  beforeEach(() => {
    Reflect.set(env, "ADMIN_USER_IDS", "op-one");
  });

  it("takes the first one's place, hides at once and alerts, due from now", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    const before = nowSeconds();

    const again = await reportAgain(reporterId, subjectId, "intimate");

    expect(again).toStrictEqual({
      status: "filed",
      reporterCount: 1,
      hiddenPendingReview: true,
    });
    const [stored, ...others] = await reportsOn(subjectId);
    expect(others).toStrictEqual([]);
    expect(stored).toMatchObject({ reporterId, reason: "intimate" });
    // The first one's note went with it.
    expect(stored?.note ?? "none").toBe("none");
    expect(stored?.createdAt).toBeGreaterThanOrEqual(before);
    expect(await statusOf(subjectId)).toBe("hidden_pending_review");
    expect(await queueRowOf(subjectId)).toStrictEqual({
      status: "pending",
      hid: 2,
    });
    expect(await alertsOwed()).toStrictEqual([
      String((stored?.createdAt ?? 0) + REMOVAL_DUE_SECONDS),
    ]);
  });

  it("keeps the new note", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();

    await reportAgain(reporterId, subjectId, "intimate", "it is me");

    expect(await reportsOn(subjectId)).toMatchObject([{ note: "it is me" }]);
  });

  it("counts the runner once, beside another who reported it", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    await reportAgain(await makeUser(), subjectId, "other");

    const again = await reportAgain(reporterId, subjectId, "intimate");

    expect(again).toMatchObject({ reporterCount: 2 });
    expect(await reportsOn(subjectId)).toHaveLength(2);
  });

  it("does so after a person approved the subject, and is told of the next decision too", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    const bystander = await makeUser();
    await reportAgain(bystander, subjectId, "other");
    await core()
      .update(reports)
      .set({ createdAt: nowSeconds() - 1000 })
      .where(eq(reports.reporterId, bystander));
    await approve(subjectId);
    const told = nowSeconds() - 500;
    await core().update(notifications).set({ read: true, createdAt: told });

    expect(await reportAgain(reporterId, subjectId, "intimate")).toMatchObject({
      hiddenPendingReview: true,
    });
    expect(await statusOf(subjectId)).toBe("hidden_pending_review");
    expect(await alertsOwed()).toHaveLength(1);
    await approve(subjectId);

    const kept = await core()
      .select({ userId: notifications.userId, read: notifications.read })
      .from(notifications)
      .where(eq(notifications.kind, "report_kept"));
    expect(kept).toHaveLength(2);
    expect(kept).toContainEqual({ userId: reporterId, read: false });
    // Their report was answered the first time.
    expect(kept).toContainEqual({ userId: bystander, read: true });
  });

  it("tells a runner again of the next decision when the last came in their report's own second", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    await approve(subjectId);
    const at = nowSeconds() - 500;
    await core().update(notifications).set({ read: true, createdAt: at });
    await core().update(reports).set({ createdAt: at });
    await reportAgain(await makeUser(), subjectId, "other");

    await approve(subjectId);

    const theirs = await core()
      .select({ read: notifications.read })
      .from(notifications)
      .where(
        and(
          eq(notifications.kind, "report_kept"),
          eq(notifications.userId, reporterId),
        ),
      );
    expect(theirs).toStrictEqual([{ read: false }]);
  });

  it("is recorded no earlier than the runner was last told of the subject", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    const other = await makeUser();
    await reportAgain(other, subjectId, "other");
    await approve(subjectId);
    // Told by a Worker whose clock is ahead of this one's.
    const told = nowSeconds() + 5;
    await core().update(notifications).set({ createdAt: told });
    await core()
      .update(notifications)
      .set({ createdAt: told + 5 })
      .where(eq(notifications.userId, other));
    await core()
      .insert(notifications)
      .values(
        [
          { kind: "report_kept", subjectId: "another" } as const,
          { kind: "content_kept", subjectId } as const,
        ].map((row) => ({
          ...row,
          id: newUlid(),
          userId: reporterId,
          body: "Told.",
          read: false,
          createdAt: told + 5,
        })),
      );

    await reportAgain(reporterId, subjectId, "intimate");

    const filed = await reportsOn(subjectId);
    expect(filed.find((row) => row.reporterId === reporterId)).toMatchObject({
      reason: "intimate",
      createdAt: told,
    });
  });

  it("is one report when the press is sent again: no second alert, and the same 48 hours", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    await reportAgain(reporterId, subjectId, "intimate");
    const filedAt = nowSeconds() - 300;
    await core().update(reports).set({ createdAt: filedAt });
    const first = await reportsOn(subjectId);
    const queued = await queueRowOf(subjectId);
    await core().delete(outbox);

    expect(await reportAgain(reporterId, subjectId, "intimate")).toMatchObject({
      status: "filed",
      reporterCount: 1,
    });

    expect(await reportsOn(subjectId)).toStrictEqual(first);
    expect(await queueRowOf(subjectId)).toStrictEqual(queued);
    expect(await alertsOwed()).toStrictEqual([]);
  });

  it("ends as one report and one alert when two arrive at once", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    // The twin files whole, after this one read that it takes the place.
    let twin: unknown;
    const gap = beforeNextWriteBatch(async () => {
      vi.restoreAllMocks();
      twin = await reportAgain(reporterId, subjectId, "intimate");
    });

    const late = await reportAgain(reporterId, subjectId, "intimate");

    expect(gap.fired()).toBe(true);
    expect(twin).toMatchObject({ hiddenPendingReview: true });
    expect(late).toMatchObject({ status: "filed", reporterCount: 1 });
    expect(await reportsOn(subjectId)).toHaveLength(1);
    expect(await alertsOwed()).toHaveLength(1);
  });

  it("is refused past the day's reports, and leaves the first as it was", async () => {
    const { reporterId, subjectId } = await reportedAsSpam();
    const first = await reportsOn(subjectId);
    await core()
      .update(rateLimits)
      .set({ count: REPORTS_PER_DAY })
      .where(
        and(
          eq(rateLimits.kind, "report-runner"),
          eq(rateLimits.subject, reporterId),
        ),
      );

    expect(await reportAgain(reporterId, subjectId, "intimate")).toStrictEqual({
      status: "limited",
    });

    expect(await reportsOn(subjectId)).toStrictEqual(first);
    expect(await statusOf(subjectId)).toBe("ok");
  });
});

const UNEQUAL_BARS = JSON.stringify({
  reports: {
    explicit: 1,
    intimate: 1,
    harassment: 3,
    spam: 3,
    not_theirs: 3,
    other: 2,
  },
  photos: {
    sexual: 0.8,
    violence: 0.8,
    "violence/graphic": 0.7,
    "self-harm": 0.7,
    "self-harm/intent": 0.7,
    "self-harm/instructions": 0.7,
  },
});

/**
Reports written straight to the table, as a crash before the hide leaves them.
*/
async function filedWithoutHide(
  subjectId: string,
  reasons: readonly ("spam" | "other")[],
): Promise<void> {
  for (const reason of reasons) {
    await core()
      .insert(reports)
      .values({
        id: newUlid(),
        reporterId: await makeUser(),
        subjectType: "entry",
        subjectId,
        reason,
        createdAt: nowSeconds(),
      });
  }
}

describe("one bar for the request and the sweep (design 232)", () => {
  let configured: unknown;
  beforeEach(() => {
    configured = Reflect.get(env, "MODERATION_THRESHOLDS");
    Reflect.set(env, "MODERATION_THRESHOLDS", UNEQUAL_BARS);
  });
  afterEach(() => {
    Reflect.set(env, "MODERATION_THRESHOLDS", configured);
  });

  it.each([
    ["other", "spam"],
    ["spam", "other"],
  ] as const)(
    "hides at the lowest bar among the reasons filed, %s then %s",
    async (first, second) => {
      const subject = await kit();

      await report({
        reporterId: await makeUser(),
        subjectType: "entry",
        subjectId: subject,
        reason: first,
      });
      const last = await report({
        reporterId: await makeUser(),
        subjectType: "entry",
        subjectId: subject,
        reason: second,
      });

      expect(last).toMatchObject({ hiddenPendingReview: true });
      expect(await statusOf(subject)).toBe("hidden_pending_review");
    },
  );

  it("leaves a lone report under its own bar alone, though another reason's bar is lower", async () => {
    const subject = await kit();
    await report({
      reporterId: await makeUser(),
      subjectType: "entry",
      subjectId: subject,
      reason: "spam",
    });

    const outcome = await reconcileUnhiddenReports(oweInCoreWhere, noPurge);

    expect(outcome.found).toBe(0);
    expect(await statusOf(subject)).toBe("ok");
  });

  it("sweeps a subject over the lowest bar among its reasons, and not one under it", async () => {
    const over = await kit();
    const under = await kit();
    await filedWithoutHide(over, ["spam", "other"]);
    await filedWithoutHide(under, ["spam", "spam"]);

    const outcome = await reconcileUnhiddenReports(oweInCoreWhere, noPurge);

    expect(outcome.found).toBe(1);
    expect(await statusOf(over)).toBe("hidden_pending_review");
    expect(await statusOf(under)).toBe("ok");
  });

  it("sweeps a subject that reached its reason's bar", async () => {
    const subject = await kit();
    await filedWithoutHide(subject, ["spam", "spam", "spam"]);

    const outcome = await reconcileUnhiddenReports(oweInCoreWhere, noPurge);

    expect(outcome.found).toBe(1);
  });
});

async function unreadHiddenNotices() {
  return core()
    .select({ userId: notifications.userId })
    .from(notifications)
    .where(
      and(
        eq(notifications.kind, "content_hidden"),
        eq(notifications.read, false),
      ),
    );
}

describe("a photo's report when an Approve lands between its count and its hide", () => {
  beforeEach(resetSafetyTables);

  it("re-opens nothing, hides nothing and tells its author nothing", async () => {
    const bar = reportersToHide("explicit", moderationThresholds());
    expect(bar).toBeGreaterThan(1);
    const photo = await photoOn(await kit());
    for (let n = 0; n < bar; n += 1) {
      await report({
        reporterId: await makeUser(),
        subjectType: "photo",
        subjectId: photo,
        reason: "explicit",
      });
    }
    await core()
      .update(reports)
      .set({ createdAt: nowSeconds() - 100 });
    await core().update(notifications).set({ read: true });
    const [row] = await core()
      .select({ id: reviewQueue.id })
      .from(reviewQueue)
      .where(eq(reviewQueue.subjectId, photo));
    if (row === undefined) throw new Error("nothing queued");
    const screenStatus = async () => {
      const [found] = await core()
        .select({ screenStatus: entryPhotos.screenStatus })
        .from(entryPhotos)
        .where(eq(entryPhotos.id, photo));
      return found?.screenStatus;
    };
    const approved: { status?: string | undefined } = {};
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    // Its second batch is its hide, after it counted itself over the bar.
    const gap = beforeWriteBatch(2, async () => {
      await resolveReview(row.id, await makeUser(), "approve");
      approved.status = await screenStatus();
    });

    await report({
      reporterId: await makeUser(),
      subjectType: "photo",
      subjectId: photo,
      reason: "explicit",
    });

    expect(gap.fired()).toBe(true);
    // As the Approve left it: back out of the hide, not hidden again.
    expect(approved.status).not.toBe("hidden_pending_review");
    expect(await screenStatus()).toBe(approved.status);
    expect(await queueRowOf(photo)).toMatchObject({ status: "approved" });
    expect(await unreadHiddenNotices()).toStrictEqual([]);
  });
});
