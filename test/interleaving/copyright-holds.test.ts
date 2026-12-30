/**
 * Every function that writes `copyright_holds`, run in every gap of every
 * other (#1595, design 502). The hold is on a kit's photo, so the Desk may
 * take the kit itself down beside it.
 */
import { vi } from "vitest";

import { copyrightHolds } from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import { deleteAfterCase } from "../../src/modules/feed/moderation/moderation";
import {
  MODERATION_RECORD_KEPT_SECONDS,
  sweepModerationRecords,
} from "../../src/modules/safety/reports/retention";
import {
  COPYRIGHT_HOLD_SECONDS,
  recordCourtAction,
  restoreAfterCase,
} from "../../src/modules/safety/takedowns/copyright-holds";
import {
  copyrightTakedown,
  COUNTERED_BEFORE_RESTORE,
  counterNoticed,
  DESK,
  HIDDEN_BEFORE_RESTORE,
  heldLeft,
  heldSince,
  HOLDS,
  onlyKit,
  pressed,
  sweep,
  SWEEP,
  type HeldKit,
} from "./held-material";
import { describeWriters, type RegisteredWriter } from "./registry";
import { db, NOW } from "./world";

interface World extends HeldKit {
  readonly holdId: string;
}

const RECORDS = "the 3-year sweep";
const RESTORES = `${HOLDS} restoreStatements`;
const PURGED = `${HOLDS} purgedWrite`;

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the Desk takes the kit down for copyright",
    sites: [`${HOLDS} copyrightHoldWrites`],
    prepare: pressed(({ entryId }) => copyrightTakedown("entry", entryId)),
  },
  {
    name: "the Desk records a counter-notice",
    sites: [`${HOLDS} recordCounterNotice`],
    prepare: pressed(({ holdId }) => counterNoticed(holdId, NOW)),
  },
  {
    name: "the Desk records a court action",
    sites: [`${HOLDS} recordCourtAction`],
    prepare: pressed(({ holdId }) => recordCourtAction(db, DESK, holdId)),
  },
  {
    name: "the case is over, and the photo restored",
    sites: [RESTORES],
    prepare: pressed(({ holdId }) => restoreAfterCase(db, DESK, holdId)),
  },
  {
    name: "the case is over, and the photo deleted",
    sites: [`${HOLDS} claimPurgeAfterCase`, `${HOLDS} failsWhileHeld`, PURGED],
    prepare: pressed(({ holdId }) => deleteAfterCase(db, DESK, holdId)),
  },
  {
    name: SWEEP,
    sites: [RESTORES, `${HOLDS} claimDuePurges`, PURGED],
    prepare: pressed(sweep),
  },
  {
    name: RECORDS,
    sites: ["safety/reports/retention.ts moderationRecordDeletes"],
    prepare: pressed(() => sweepModerationRecords(db)),
  },
];

type Start = "its 30 days up" | "its restore due" | "in court";

const STARTS: readonly Start[] = [
  "its 30 days up",
  "its restore due",
  "in court",
];

/**
 * A hold on the kit's photo, and an older one restored more than three
 * years ago, whose kit is gone.
 */
async function seed(start: Start): Promise<World> {
  const kit = await onlyKit();
  const isUp = start === "its 30 days up";
  const holdId = await heldSince(
    isUp ? NOW - COPYRIGHT_HOLD_SECONDS : HIDDEN_BEFORE_RESTORE,
    "photo",
    kit.photoId,
  );
  if (!isUp) await counterNoticed(holdId, COUNTERED_BEFORE_RESTORE);
  if (start === "in court") await recordCourtAction(db, DESK, holdId);
  const settledAt = NOW - MODERATION_RECORD_KEPT_SECONDS - 1;
  await db.insert(copyrightHolds).values({
    id: newUlid(),
    moderationActionId: newUlid(),
    subjectType: "entry",
    subjectId: newUlid(),
    ownerId: kit.userId,
    entryId: newUlid(),
    status: "restored",
    hiddenAt: settledAt,
    purgeAt: settledAt,
    settledAt,
  });
  vi.setSystemTime(NOW * 1000);
  return { ...kit, holdId };
}

describeWriters("copyrightHolds", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: heldLeft,
  rows: () => db.select().from(copyrightHolds),
  // One daily firing runs both, one after the other.
  apart: [[SWEEP, RECORDS]],
});
