/**
 * Blocking (W2), which is the runner's own tool and not ours. Three
 * promises the screen's copy makes, kept here:
 *
 * - **Both directions.** One row, read from both ends, which is why
 *   `blocks_blocked` exists as well as the primary key.
 * - **Quiet.** Nothing notifies the blocked runner; there is no
 *   notification insert here, on purpose.
 * - **Still counts anonymously.** A blocked runner's verdicts stay in the
 *   conditions aggregate, because those name nobody, so the consensus path
 *   must not read `blocks` (`test/safety/visibility.test.ts` pins it).
 */
import { and, count, eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { blocks, follows, userProfiles } from "../../../db/schema-core";
import { coreDb, primaryCoreDb } from "../../../env";
import type { PrimaryCoreDb } from "../../../env";
import { takeBackAsShown } from "../../../lib/sql/held-delete";
import { columnSetAmong } from "../../../lib/sql/keyed-read";
import { nowSeconds } from "../../../lib/now";
import { keyRow } from "../../ops/create-keys";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { counted } from "../limits";

/**
 * The follow running from `followerId` to `followeeId`, if there is one,
 * by the table's key. Here, below both: a block ends the pair's follows by
 * it, and `feed`, which owns the table and follows by it, may import
 * `safety`, never the other way.
 */
export function followBetween(followerId: string, followeeId: string) {
  return and(
    eq(follows.followerId, followerId),
    eq(follows.followeeId, followeeId),
  );
}

function db() {
  return coreDb();
}

export class SelfBlockError extends Error {
  constructor() {
    super("a runner cannot block themselves");
  }
}

const NAMES_NOBODY = "";

/**
 * Blocks `blockedId` for `blockerId`. Blocking someone already blocked is
 * a no-op, because a retried submit must not fail (law 8b).
 *
 * **A press's key outlives the block** (#1405): it is written in the
 * block's batch and kept after an Unblock, so a late duplicate of the
 * press changes nothing.
 *
 * **Only a runner with a profile is blocked**, so an invented id writes
 * nothing and keeps no key. There is no cap on blocks, on purpose.
 */
export async function blockRunner(
  blockerId: string,
  blockedId: string,
  key?: string,
): Promise<void> {
  const database = primaryCoreDb();
  const writes = blockWrites(database, blockerId, blockedId);
  if (key === undefined) {
    await database.batch(writes);
    return;
  }
  const runnerThere = runnerExists(blockedId);
  // The press's key first, and guarded: a press already answered, even
  // by a twin that ran alongside this one, writes nothing at all, and nor
  // does one for a runner who is not there (`runnerExists`).
  await runGuarded(database, [
    ...guarded(
      database,
      keyRow(database, {
        userId: blockerId,
        kind: "block",
        key,
        // Names nobody: the key outlives the block, and the blocked
        // runner's purge, which forgets them everywhere, could not find
        // it. Only the key is ever read.
        targetId: NAMES_NOBODY,
        while: runnerThere,
      }),
      "block-press",
    ),
    ...writes,
  ]);
}

/**
 * A block's two writes, for a batch: the block, only of a runner who
 * exists (design 232) and only while `also` holds as the batch runs, and
 * the end of the pair's follows, both ways (SA-L02), only where a block
 * then stands. `blockRunner` runs them alone; W1's Send and block runs
 * them in the report's own batch (#1472).
 */
export function blockWrites(
  database: PrimaryCoreDb,
  blockerId: string,
  blockedId: string,
  also: SQL = sql`1`,
) {
  if (blockerId === blockedId) throw new SelfBlockError();
  const pairFollows = or(
    followBetween(blockerId, blockedId),
    followBetween(blockedId, blockerId),
  );
  const blockStands = sql`exists (select 1 from ${blocks} where ${blocks.blockerId} = ${blockerId} and ${blocks.blockedId} = ${blockedId})`;
  return [
    // Drizzle names every column of `blocks`, in the table's order.
    // batch-unguarded -- the delete after it is held to a block standing,
    // so one that did not land ends no follows unless one already stood
    database
      .insert(blocks)
      .select(
        sql`select ${blockerId}, ${blockedId}, ${nowSeconds()} where ${runnerExists(blockedId)} and ${also}`,
      )
      .onConflictDoNothing(),
    // batch-unguarded -- a pair with no follow between them has none to end,
    // and they end only where the block before it stands (`blockStands`)
    database.delete(follows).where(and(pairFollows, blockStands)),
  ] as const;
}

/**
Whether `userId` is a runner: one with a profile, as anyone a runner can see is.
*/
function runnerExists(userId: string): SQL {
  return sql`exists (select 1 from ${userProfiles} where ${userProfiles.userId} = ${userId})`;
}

/**
How many runners `blockerId` has blocked: Settings' line, without the roster.
*/
export async function blockedCount(blockerId: string): Promise<number> {
  const rows = await db()
    .select({ n: count() })
    .from(blocks)
    .where(eq(blocks.blockerId, blockerId));
  return counted(rows);
}

function blockBetween(blockerId: string, blockedId: string) {
  return and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId));
}

/**
 * Unblocks, taking effect immediately. W2: "Unblocking takes effect
 * immediately and doesn't re-follow anyone" — so this touches `blocks` and
 * nothing else. Restoring a follow would be inventing an intent.
 *
 * **Held to the block W2 listed** (design 324, #1405), by when it was
 * made (`takeBackAsShown`).
 */
export async function unblockRunner(
  blockerId: string,
  shown: Readonly<{ userId: string; blockedAt: number }>,
): Promise<void> {
  await takeBackAsShown(db(), blocks, blockBetween(blockerId, shown.userId), {
    at: blocks.createdAt,
    shown: shown.blockedAt,
  });
}

/**
 * The one-pair case of `blockedAmong`. `blocks_pk` leads on `blocker_id`,
 * so a one-element `inArray` is still an index seek.
 */
export async function isBlocked(
  blockerId: string,
  blockedId: string,
): Promise<boolean> {
  const blocked = await blockedAmong(blockerId, [blockedId]);
  return blocked.has(blockedId);
}

/**
 * Every user id this viewer must not see and must not be seen by. One
 * query with an OR, not two, so D1 bills once; `blocks_pk` serves one side
 * and `blocks_blocked` the other.
 */
export async function hiddenCounterpartIds(
  viewerId: string,
): Promise<string[]> {
  const rows = await db()
    .select({
      blockerId: blocks.blockerId,
      blockedId: blocks.blockedId,
    })
    .from(blocks)
    .where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)));
  // Whichever end is not the viewer is the counterpart. A self-block cannot
  // exist (blockRunner refuses it), so this never returns the viewer.
  return rows.map((row) =>
    row.blockerId === viewerId ? row.blockedId : row.blockerId,
  );
}

export interface BlockedRunner {
  userId: string;
  username: string | undefined;
  blockedAt: number;
}

export async function blockedRunners(
  blockerId: string,
): Promise<BlockedRunner[]> {
  // LEFT, not inner: a runner whose handle is withheld (`notBlockedBack`),
  // or who has no profile row, must still appear on the roster.
  // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; blockedRunners reads a runner's blocks with each blocked handle, a fact no other query states
  const rows = await db()
    .select({
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; blockedRunners reads a runner's blocks with each blocked handle, a fact no other query states
      blockedId: blocks.blockedId,
      createdAt: blocks.createdAt,
      username: userProfiles.username,
    })
    .from(blocks)
    .leftJoin(
      userProfiles,
      and(eq(userProfiles.userId, blocks.blockedId), notBlockedBack(blockerId)),
    )
    .where(eq(blocks.blockerId, blockerId));

  return rows.map((row) => ({
    userId: row.blockedId,
    username: row.username ?? undefined,
    blockedAt: row.createdAt,
  }));
}

/**
 * SA-M8: a runner who has blocked the roster's owner back is listed without
 * a handle, so the row can still be unblocked and the handle is never read
 * across a block. A probe on `blocks_pk` (blocker, blocked) per row.
 */
const back = alias(blocks, "back");
function notBlockedBack(blockerId: string) {
  return sql`not exists (select 1 from ${blocks} as ${sql.identifier("back")} where ${back.blockerId} = ${blocks.blockedId} and ${back.blockedId} = ${blockerId})`;
}

/**
Which of these users this viewer has blocked.
*/
export async function blockedAmong(
  blockerId: string,
  candidateIds: readonly string[],
): Promise<Set<string>> {
  // The membership clause is `columnSetAmong`'s to build, which is what
  // stops this returning every runner the blocker has ever blocked rather
  // than the ones on the page being filtered.
  return columnSetAmong(
    db(),
    blocks,
    blocks.blockedId,
    blocks.blockedId,
    candidateIds,
    eq(blocks.blockerId, blockerId),
  );
}
