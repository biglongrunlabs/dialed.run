/**
 * Every function that writes `held_take_downs`, run in every gap of every
 * other (#1595, design 502): what the Desk takes down while a copyright
 * hold keeps it, which no hold's end gives back.
 */
import { eq } from "drizzle-orm";
import { vi } from "vitest";

import {
  entryPhotos,
  heldTakeDowns,
  outfitEntries,
  reviewQueue,
  takedownRequests,
} from "../../src/db/schema-core";
import { newUlid, ulidSchema } from "../../src/lib/ids";
import { decideReview } from "../../src/modules/feed/moderation";
import { decideRemovalRequest } from "../../src/modules/feed/moderation/removal-requests";
import { oweInCoreWhere } from "../../src/modules/ops/outbox/owe-in-core";
import { publiclyVisibleEntry } from "../../src/modules/safety/rules/visibility";
import { restoreDueHolds } from "../../src/modules/safety/takedowns/copyright-holds";
import { fileTakedownRequest } from "../../src/modules/safety/takedowns/takedown-requests";
import { limitsOff } from "../limits-posture";
import { noPurge } from "../purge-spy";
import { shownRequestOf } from "../safety/helpers";
import {
  COUNTERED_BEFORE_RESTORE,
  counterNoticed,
  DAY,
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
import { db, EARLIER, named, NOW, purge, request } from "./world";

type Remove = Parameters<typeof decideReview>[2];

interface World extends HeldKit {
  /**
  The Remove as its Review page would send it.
  */
  readonly kitRemoval: Remove;
  readonly requestId: string;
  readonly requestShown: Awaited<ReturnType<typeof shownRequestOf>>;
}

const KEEPS = `${HOLDS} takenDownWrite`;
const PURGE = "the purge";

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the Desk removes the kit",
    sites: [KEEPS],
    prepare: pressed(({ kitRemoval }) => decideReview(db, DESK, kitRemoval)),
  },
  {
    name: "the Desk takes the kit down for a request",
    sites: [KEEPS],
    prepare: pressed(({ requestId, requestShown }) =>
      decideRemovalRequest(
        db,
        DESK,
        requestId,
        {
          outcome: "removed",
          idempotencyKey: newUlid(),
          shown: requestShown,
        },
        undefined,
        noPurge,
      ),
    ),
  },
  {
    name: SWEEP,
    sites: [`${HOLDS} forgetGoneTakeDowns`],
    prepare: pressed(sweep),
  },
  {
    name: PURGE,
    sites: ["account/purge/purge.ts deleteAccountRows"],
    prepare: pressed(purge),
  },
];

type Start = "its restore due" | "taken down, the hold over, and leaving";

const STARTS: readonly Start[] = [
  "its restore due",
  "taken down, the hold over, and leaving",
];

/**
An open Review row on each subject, and the Remove its page would send.
*/
async function removalsOf(
  kit: HeldKit,
): Promise<{ readonly kitRemoval: Remove; readonly photoRemoval: Remove }> {
  const source = "reports";
  const kitRow = ulidSchema.parse(newUlid());
  const photoRow = ulidSchema.parse(newUlid());
  const row = { source, createdAt: EARLIER, openedAt: EARLIER } as const;
  await db.insert(reviewQueue).values([
    { ...row, id: kitRow, subjectType: "entry", subjectId: kit.entryId },
    { ...row, id: photoRow, subjectType: "photo", subjectId: kit.photoId },
  ]);
  const remove = {
    action: "remove",
    reason: "spam",
    shown: { openedAt: EARLIER, source, readAt: EARLIER },
  } as const;
  return {
    kitRemoval: { ...remove, queueId: kitRow },
    photoRemoval: { ...remove, queueId: photoRow },
  };
}

/**
A removal request for the kit, as the form files one.
*/
async function requested(entryId: string): Promise<string> {
  await fileTakedownRequest(
    db,
    {
      email: "asks@example.test",
      signature: "Sam Runner",
      location: `https://dialed.run/kit/${entryId}`,
      description: "",
      isAttested: true,
      idempotencyKey: newUlid(),
      attempt: { token: "token" },
      remoteIp: "203.0.113.9",
      posture: limitsOff(),
    },
    {
      verify: () => Promise.resolve({ ok: true }),
      oweWhere: oweInCoreWhere,
      purge: noPurge,
    },
  );
  const [row] = await db.select().from(takedownRequests);
  if (row === undefined) throw new Error("the request was not filed");
  return row.id;
}

/**
 * A kit and its photo, each waiting in Review, the kit asked about on
 * `/takedown`, and a copyright hold on the kit.
 */
async function seed(start: Start): Promise<World> {
  const kit = await onlyKit();
  const { kitRemoval, photoRemoval } = await removalsOf(kit);
  const requestId = await requested(kit.entryId);
  const holdId = await heldSince(HIDDEN_BEFORE_RESTORE, "entry", kit.entryId);
  await counterNoticed(holdId, COUNTERED_BEFORE_RESTORE);
  if (start === "taken down, the hold over, and leaving") {
    // The hold's end leaves the photo's row to the next sweep, and with it
    // here is one whose photo is gone already.
    await decideReview(db, DESK, photoRemoval);
    await restoreDueHolds(db, NOW);
    await db.insert(heldTakeDowns).values({
      actionId: newUlid(),
      subjectType: "photo",
      subjectId: newUlid(),
      entryId: kit.entryId,
      ownerId: kit.userId,
      createdAt: EARLIER,
    });
    await request(kit.sessionId);
  }
  const requestShown = await shownRequestOf(requestId);
  vi.setSystemTime(NOW * 1000);
  return { ...kit, kitRemoval, requestId, requestShown };
}

/**
 * What other runners can see now, and everything left once the next day's
 * sweep has run: a take-down of held material is out of sight at once, and
 * its delete, and then its row, are owed to that sweep. When a request was
 * settled is no difference between two orders: a press that finds the kit
 * taken down for it settles it a moment later.
 */
async function stateOf(world: World): Promise<string> {
  const seen = await db
    .select({ kit: outfitEntries.audience, photo: entryPhotos.screenStatus })
    .from(outfitEntries)
    .leftJoin(entryPhotos, eq(entryPhotos.entryId, outfitEntries.id))
    .where(publiclyVisibleEntry());
  vi.setSystemTime((NOW + DAY) * 1000);
  await sweep();
  const asked = await db.select().from(takedownRequests);
  return [
    JSON.stringify(seen),
    await heldLeft(world),
    named(
      JSON.stringify(
        asked.map((row) => ({ ...row, resolvedAt: row.resolvedAt !== null })),
      ),
      world.names,
    ),
  ].join("\n--\n");
}

describeWriters("heldTakeDowns", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf,
  rows: () => db.select().from(heldTakeDowns),
  // The daily firing runs the purge last, once the sweep is done.
  apart: [[SWEEP, PURGE]],
});
