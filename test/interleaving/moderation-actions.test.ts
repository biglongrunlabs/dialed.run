/**
 * Every function that writes `moderation_actions`, run in every gap of every
 * other (#1595, design 502). Two of them write the table for most of the
 * Desk, so a press stands for each kind of thing recorded: an account closed,
 * reopened, kept or renamed, a kit removed, and one its runner took back.
 */
import { asc } from "drizzle-orm";
import { vi } from "vitest";

import {
  moderationActions,
  notifications,
  outfitEntries,
  reports,
  reviewQueue,
  usernameHistory,
  userProfiles,
} from "../../src/db/schema-core";
import { ulidSchema, type Ulid } from "../../src/lib/ids";
import { forceRename } from "../../src/modules/account/handles";
import { retractEntry } from "../../src/modules/feed/entries/retract";
import { decideReview } from "../../src/modules/feed/moderation";
import { fileReport } from "../../src/modules/safety/reports/reports";
import {
  MODERATION_RECORD_KEPT_SECONDS,
  sweepModerationRecords,
} from "../../src/modules/safety/reports/retention";
import type { ShownRow } from "../../src/modules/safety/review/review";
import { removalStatements } from "../../src/modules/safety/rules/contracts";
import {
  flaggedAtOf,
  keepAccount,
} from "../../src/modules/safety/runners/account-flags";
import { unbanUser } from "../../src/modules/safety/runners/bans";
import {
  placeholderHandle,
  renameRecord,
} from "../../src/modules/safety/runners/rename";
import { seedUser } from "../email/helpers";
import { noPurge } from "../purge-spy";
import { oweInCore } from "../queue-fakes";
import { DESK, onlyKit, pressed, type HeldKit } from "./held-material";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  closeAccount,
  db,
  EARLIER,
  emailsToSend,
  gatesOf,
  leftIn,
  named,
  NOW,
  rethrow,
} from "./world";

const RECORDS = "safety/rules/moderation-actions.ts";
const ALWAYS = `${RECORDS} moderationActionInsert`;
const WHILE = `${RECORDS} moderationActionInsertWhere`;

interface World extends HeldKit {
  /**
  When the removal that flags the runner was made, as the Desk showed it.
  */
  readonly flaggedAt: number;
  readonly queueId: Ulid;
  readonly shown: ShownRow;
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the Desk closes the account",
    sites: [ALWAYS],
    prepare: pressed(({ userId }) => closeAccount(userId, false)),
  },
  {
    name: "the Desk reopens the account",
    sites: [WHILE],
    prepare: pressed(({ userId }) =>
      unbanUser(userId, DESK, { seenBannedAt: EARLIER }),
    ),
  },
  {
    name: "the Desk keeps the flagged account",
    sites: [WHILE],
    prepare: pressed(({ userId, flaggedAt }) =>
      keepAccount(db, userId, DESK, flaggedAt),
    ),
  },
  {
    name: "the Desk renames the runner",
    sites: [WHILE],
    prepare: pressed(({ userId }) =>
      forceRename(
        db,
        {
          userId,
          shown: "runner_one",
          typed: placeholderHandle(1),
          reason: "Pretends to be someone else",
          recordedAs: renameRecord(db, {
            userId,
            actorId: DESK,
            reason: "Pretends to be someone else",
          }),
        },
        noPurge,
      ),
    ),
  },
  {
    name: "the Desk removes the kit",
    sites: [ALWAYS],
    prepare: pressed(({ queueId, shown }) =>
      decideReview(db, DESK, {
        action: "remove",
        reason: "intimate",
        queueId,
        shown,
      }),
    ),
  },
  {
    name: "the runner deletes the kit",
    sites: ["safety/review/withdrawn.ts withdrawnUnderReview"],
    prepare: pressed(async ({ sessionId, entryId }) =>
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
    prepare: pressed(() => sweepModerationRecords(db)),
  },
];

type Start = "flagged" | "closed, the flag over three years old";

const STARTS: readonly Start[] = [
  "flagged",
  "closed, the flag over three years old",
];

/**
 * A runner flagged by an earlier removal, with a kit hidden and in Review
 * for the same reason: their account open, or closed since.
 */
async function seed(start: Start): Promise<World> {
  await db.delete(usernameHistory);
  const kit = await onlyKit();
  const { userId, entryId } = kit;
  const isClosed = start !== "flagged";
  const flaggedAt =
    (isClosed ? NOW - MODERATION_RECORD_KEPT_SECONDS : EARLIER) - 1;
  await db.insert(moderationActions).values({
    id: "flag",
    actorId: DESK,
    action: "remove",
    subjectType: "photo",
    subjectId: "gone",
    subjectOwnerId: userId,
    reason: removalStatements.intimate,
    createdAt: flaggedAt,
  });
  const { userId: reporterId } = await seedUser();
  await db.insert(userProfiles).values({ userId: reporterId });
  await fileReport(
    {
      reporterId,
      subjectType: "entry",
      subjectId: entryId,
      reason: "intimate",
    },
    oweInCore,
    noPurge,
  );
  if (isClosed) await closeAccount(userId, false);
  const [row] = await db.select().from(reviewQueue);
  if (row === undefined) throw new Error("the kit has no Review row");
  vi.setSystemTime(NOW * 1000);
  return {
    ...kit,
    flaggedAt,
    queueId: ulidSchema.parse(row.id),
    shown: { openedAt: row.openedAt, source: row.source, readAt: NOW - 1 },
  };
}

/**
 * The records, whether the runner is flagged by them, and what they record:
 * the account, its handles, the kit and its review, and who is told.
 */
async function stateOf({ userId, names }: World): Promise<string> {
  const [records, reviews] = await db.batch([
    db
      .select({
        actor: moderationActions.actorId,
        action: moderationActions.action,
        of: moderationActions.subjectType,
        subject: moderationActions.subjectId,
        reason: moderationActions.reason,
        at: moderationActions.createdAt,
      })
      .from(moderationActions)
      .orderBy(asc(moderationActions.createdAt), asc(moderationActions.action)),
    db
      .select({ status: reviewQueue.status, by: reviewQueue.resolvedBy })
      .from(reviewQueue),
  ]);
  const flags = await flaggedAtOf(db, [userId]);
  return [
    named(
      JSON.stringify(
        {
          records,
          reviews,
          flaggedAt: flags.get(userId),
          emails: await emailsToSend(),
        },
        undefined,
        1,
      ),
      names,
    ),
    await leftIn(
      [userProfiles, usernameHistory, outfitEntries, reports, notifications],
      names,
    ),
  ].join("\n--\n");
}

describeWriters("moderationActions", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf,
  rows: () => db.select().from(moderationActions),
});
