/**
 * Every function that writes `review_queue`, run in every gap of every
 * other (#1595, design 502). The runner's delete of a kit stands for each
 * delete that settles what is open about its subject.
 */
import { vi } from "vitest";

import {
  notifications,
  outfitEntries,
  reports,
  reviewQueue,
  runConditions,
  runs,
  userProfiles,
} from "../../src/db/schema-core";
import { ulidSchema, type Ulid } from "../../src/lib/ids";
import { retractEntry } from "../../src/modules/feed/entries/retract";
import { decideReview } from "../../src/modules/feed/moderation";
import { fileReport } from "../../src/modules/safety/reports/reports";
import {
  MODERATION_RECORD_KEPT_SECONDS,
  sweepModerationRecords,
} from "../../src/modules/safety/reports/retention";
import {
  RELEASE_WINDOW_S,
  releaseHolds,
} from "../../src/modules/safety/review/release";
import {
  releaseStaleClaims,
  type ShownRow,
} from "../../src/modules/safety/review/review";
import { seedUser } from "../email/helpers";
import { makeEntry, makeRun } from "../feed/helpers";
import { noPurge } from "../purge-spy";
import { oweInCore } from "../queue-fakes";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  emailsToSend,
  gatesOf,
  leftIn,
  named,
  NOW,
  onlyRunner,
  rethrow,
  signIn,
} from "./world";

const REVIEW = "safety/review/review.ts";
const OPENS = `${REVIEW} enqueueForReview`;
const SETTLES = `${REVIEW} reviewResolution`;
const OPERATOR = "operator";

interface World {
  /**
  The kit's runner, and another who has not reported it yet.
  */
  readonly sessionId: string;
  readonly otherSessionId: string;
  readonly entryId: string;
  readonly queueId: Ulid;
  /**
  The row as the Desk's page showed it.
  */
  readonly shown: ShownRow;
  readonly names: Readonly<Record<string, string>>;
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "another runner reports the kit",
    sites: [OPENS],
    prepare: ({ otherSessionId, entryId }) =>
      Promise.resolve(async () =>
        reportedBy(await gatesOf(otherSessionId).verifiedUserId(), entryId),
      ),
  },
  {
    name: "the Desk approves it",
    sites: [SETTLES, OPENS],
    prepare: ({ queueId, shown }) =>
      Promise.resolve(() =>
        decideReview(db, OPERATOR, { action: "approve", queueId, shown }),
      ),
  },
  {
    name: "the Desk removes it",
    sites: [`${REVIEW} openSubject`, SETTLES],
    prepare: ({ queueId, shown }) =>
      Promise.resolve(() =>
        decideReview(db, OPERATOR, {
          action: "remove",
          reason: "spam",
          queueId,
          shown,
        }),
      ),
  },
  {
    name: "the Desk releases the day's holds",
    sites: [`${REVIEW} claimForReview`, SETTLES, `${REVIEW} handBack`],
    prepare: () =>
      Promise.resolve(() =>
        releaseHolds("reports", NOW - RELEASE_WINDOW_S, "releaser"),
      ),
  },
  {
    name: "the hourly sweep takes back dead claims",
    sites: [`${REVIEW} handBack`],
    prepare: () => Promise.resolve(() => releaseStaleClaims()),
  },
  {
    name: "the runner deletes the kit",
    sites: [`${REVIEW} settleOpenReviews`],
    prepare: ({ sessionId, entryId }) =>
      Promise.resolve(async () =>
        retractEntry(
          db,
          await gatesOf(sessionId).requireUserId(),
          entryId,
          rethrow,
          noPurge,
        ),
      ),
  },
  {
    name: "the 3-year sweep",
    sites: ["safety/reports/retention.ts moderationRecordDeletes"],
    prepare: () => Promise.resolve(() => sweepModerationRecords()),
  },
];

function reportedBy(reporterId: string, entryId: string): Promise<unknown> {
  return fileReport(
    { reporterId, subjectType: "entry", subjectId: entryId, reason: "spam" },
    oweInCore,
    noPurge,
  );
}

type Start = "reported once" | "hidden" | "claimed" | "approved long ago";

const STARTS: readonly Start[] = [
  "reported once",
  "hidden",
  "claimed",
  "approved long ago",
];

/**
Another runner, with a confirmed address.
*/
async function another(username: string): Promise<string> {
  const { userId } = await seedUser();
  await db.insert(userProfiles).values({ userId, username });
  return userId;
}

/**
 * A shared kit and its Review row: opened by one report, which hides
 * nothing; by two, which hide it; claimed by a release that died; or
 * approved more than three years ago, its reports gone since.
 */
async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    reports,
    reviewQueue,
    outfitEntries,
    runConditions,
    runs,
  ]);
  const runId = await makeRun({ userId });
  const entryId = await makeEntry({ userId, runId, createdAt: EARLIER });
  const other = await another("runner_two");
  await reportedBy(await another("runner_three"), entryId);
  if (start === "hidden" || start === "claimed") {
    await reportedBy(await another("runner_four"), entryId);
  }
  if (start === "claimed") {
    await db.update(reviewQueue).set({
      status: "reviewing",
      resolvedBy: "releaser",
      claimedAt: EARLIER,
    });
  } else if (start === "approved long ago") {
    const decided = NOW - MODERATION_RECORD_KEPT_SECONDS - 1;
    await db.delete(reports);
    await db.update(reviewQueue).set({
      status: "approved",
      openedAt: decided,
      resolvedBy: OPERATOR,
      resolvedAt: decided,
      approvedAt: decided,
    });
  }
  const [row] = await db.select().from(reviewQueue);
  if (row === undefined) throw new Error("the kit has no Review row");
  vi.setSystemTime(NOW * 1000);
  return {
    sessionId,
    otherSessionId: await signIn(other),
    entryId,
    queueId: ulidSchema.parse(row.id),
    shown: { openedAt: row.openedAt, source: row.source, readAt: NOW - 1 },
    names: { RUNNER: userId, OTHER: other, RUN: runId, ENTRY: entryId },
  };
}

/**
 * The Review rows, a settled one without when it was last opened and what
 * that hid: past the decision, only the hourly limits on hides read those.
 */
async function reviewsLeft(names: World["names"]): Promise<string> {
  const rows = await db.select().from(reviewQueue);
  return rows
    .map((row) => {
      const isSettled = row.status === "approved" || row.status === "removed";
      const read = isSettled ? { ...row, openedAt: "", hid: "" } : row;
      return named(JSON.stringify(read), names);
    })
    .join("\n");
}

/**
What a Remove leaves once a second report has landed before it.
*/
const BOTH_TOLD = [
  `{"id":"minted","subjectType":"entry","subjectId":"ENTRY","source":"reports","status":"removed","resolvedBy":"operator","resolvedAt":1800000001,"approvedAt":null,"claimedAt":null,"createdAt":1799996400,"openedAt":"","hid":""}`,
  "--",
  `{"id":"minted","reporterId":"minted","subjectType":"entry","subjectId":"ENTRY","reason":"spam","note":null,"createdAt":1799996400}`,
  `{"id":"minted","reporterId":"OTHER","subjectType":"entry","subjectId":"ENTRY","reason":"spam","note":null,"createdAt":1800000000}`,
  // No kit.
  "--",
  "",
  "--",
  `{"id":"minted","userId":"minted","kind":"report_removed","subjectId":"ENTRY","body":"We removed what you reported.","linkId":null,"read":false,"createdAt":1800000001}`,
  `{"id":"minted","userId":"OTHER","kind":"report_removed","subjectId":"ENTRY","body":"We removed what you reported.","linkId":null,"read":false,"createdAt":1800000001}`,
  `{"id":"minted","userId":"RUNNER","kind":"content_removed","subjectId":"ENTRY","body":"A moderator removed your run from the feed: it's an ad or spam.","linkId":null,"read":false,"createdAt":1800000001}`,
  "--",
  "[]",
].join("\n");

describeWriters("reviewQueue", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ names }) =>
    [
      await reviewsLeft(names),
      await leftIn([reports, outfitEntries, notifications], names),
      JSON.stringify(await emailsToSend()),
    ].join("\n--\n"),
  rows: () => db.select().from(reviewQueue),
  // Right all the same. The Remove lands before the second report's hide, so
  // the kit goes, both reporters are told, and there is nothing left to hide.
  // In turn, the hide opens the row again and the Remove, decided on the row
  // as it was, is refused.
  known: {
    "reported once: another runner reports the kit, while the Desk removes it":
      [{ gap: 3, left: BOTH_TOLD }],
  },
});
