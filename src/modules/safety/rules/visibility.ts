/**
 * What "visible to the public" means for an entry, in one place: every read
 * that shows entries to strangers imports it. A copy that missed a clause
 * would fail silently, worst of all in the consensus aggregate.
 */
import { and, eq, ne, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import {
  blocks,
  entryPhotos,
  outfitEntries,
  reports,
  sharedAudience,
  userProfiles,
  worldAudience,
} from "../../../db/schema-core";
import { runnerInStanding, runnerNotLeaving } from "./runner-standing";

/**
 * The entry is shared (`runners` or `world`, D-109, D-151), nothing is pending
 * or settled against it, and its author is neither banned nor leaving; for a
 * named viewer, also no block either way and no report of it by them.
 *
 * **Without a viewer this is the anonymous rule**, for numbers everyone reads:
 * a block or a reporter's own hide must not move a count anybody else sees.
 * Every read that shows entries to a person names them.
 *
 * **All of it in SQL** (R-107, R-108), so a `LIMIT` returns the first N
 * survivors, not the survivors of the first N.
 *
 * The audience clause must stay `sharedAudience`, the expression
 * `entries_shared_created` is partial on; with a `created_at` range the read
 * is then an index seek.
 */
export function publiclyVisibleEntry(viewerId?: string): SQL | undefined {
  return and(
    sharedAudience(outfitEntries.audience),
    ...inStanding(),
    ...(viewerId === undefined
      ? []
      : [
          notBlockedEitherWay(viewerId, outfitEntries.userId),
          ...notReportedBy(viewerId),
        ]),
  );
}

/**
 * What a signed-out visitor may see (D-151): a PUBLIC kit, under the same
 * moderation, ban and leaving clauses as the anonymous rule above. The one
 * predicate every open-web read uses; a signed-in stranger's reads use
 * `publiclyVisibleEntry`, which admits SHARED kits too.
 */
export function worldVisibleEntry(): SQL | undefined {
  return and(worldAudience(outfitEntries.audience), ...inStanding());
}

/**
 * What both rules ask beyond the audience, in the index's column order
 * after it: nothing pending or settled against the entry, and its author
 * neither banned nor leaving.
 */
function inStanding(): SQL[] {
  return [
    eq(outfitEntries.moderationStatus, "ok"),
    authorNotBanned(),
    runnerNotLeaving(outfitEntries.userId),
  ];
}

/**
 * What a signed-in viewer may open: their own entry whatever its state —
 * "fail open for the owner" — and anyone else's by the rule above.
 *
 * The owner half is why this is a second export rather than an argument:
 * a feed of strangers must never pick it up, and a read of one entry
 * (detail, a photo, a Useful) always needs it.
 */
export function entryVisibleTo(viewerId: string): SQL | undefined {
  return or(eq(outfitEntries.userId, viewerId), publiclyVisibleEntry(viewerId));
}

/**
 * A ban hides everything its runner posted (packet 106 §4, audit 0.3), and
 * so does being a system account (design 193, #533): the smoke account
 * never shares a kit, and if one ever were shared nobody would see it or
 * count it. The profile's primary key answers both, and a runner with no
 * profile row is neither — the same default `banStateOf` keeps.
 */
function authorNotBanned(): SQL {
  return sql`not exists (select 1 from ${userProfiles} where ${userProfiles.userId} = ${outfitEntries.userId} and (${userProfiles.bannedAt} is not null or ${userProfiles.systemAccount} = 1))`;
}

/**
 * W2 promises both directions: "They can't see your entries" and "You
 * won't see them in the feed" — and, for a runner, "They can't … find you
 * in search" (FEED-7, R-107). One row, read from both ends — `blocks_pk`
 * leads on `blocker_id`, `blocks_blocked` on `blocked_id` — so the
 * `NOT EXISTS` per candidate is two index probes and never a scan.
 *
 * `runnerId` is the column naming the other runner: an entry's author
 * here, a profile row's user in the feed's search and H. One gate, so a
 * block means the same thing wherever the subject is a person.
 */
export function notBlockedEitherWay(
  viewerId: string,
  runnerId: SQLiteColumn,
): SQL {
  return sql`not exists (select 1 from ${blocks} where (${blocks.blockerId} = ${viewerId} and ${blocks.blockedId} = ${runnerId}) or (${blocks.blockerId} = ${runnerId} and ${blocks.blockedId} = ${viewerId}))`;
}

/**
 * W1: "The entry is hidden from your feed straight away, whatever we
 * decide." The report row is the hide, and only for the person who filed
 * it — `reports_one_per_reporter` is (reporter, type, subject), exactly
 * this probe.
 *
 * A report of one of the entry's photos hides the whole kit from its
 * reporter too, as a report of the kit does (owner, 2026-11-21, #933).
 * That probe walks the viewer's photo reports on the same index and
 * reads each photo by its primary key.
 */
function notReportedBy(viewerId: string): SQL[] {
  return [
    sql`not exists (select 1 from ${reports} where ${reports.reporterId} = ${viewerId} and ${reports.subjectType} = 'entry' and ${reports.subjectId} = ${outfitEntries.id})`,
    sql`not exists (select 1 from ${reports} inner join ${entryPhotos} on ${entryPhotos.id} = ${reports.subjectId} where ${reports.reporterId} = ${viewerId} and ${reports.subjectType} = 'photo' and ${entryPhotos.entryId} = ${outfitEntries.id})`,
  ];
}

/**
 * D-68: a runner whose profile the viewer reported is gone from that
 * viewer's search and H straight away — W1's promise for an entry, kept
 * for a person. Only for the reporter, like `notReportedBy`: the report
 * row is the hide, and `reports_one_per_reporter` (reporter, type,
 * subject) is exactly this probe. A profile report's subject is the
 * runner's user id.
 */
function profileNotReportedBy(viewerId: string, runnerId: SQLiteColumn): SQL {
  return sql`not exists (select 1 from ${reports} where ${reports.reporterId} = ${viewerId} and ${reports.subjectType} = 'profile' and ${reports.subjectId} = ${runnerId})`;
}

/**
 * Whether `viewerId` may see a runner at all: in standing
 * (`runnerInStanding`), not in a block pair with the viewer, not a profile the
 * viewer reported (D-68). The visibility floor for every surface that shows a
 * runner: a new exclusion belongs here, and callers add their own predicate
 * beside it.
 */
export function runnerVisibleToViewer(viewerId: string) {
  return and(
    runnerInStanding(),
    notBlockedEitherWay(viewerId, userProfiles.userId),
    profileNotReportedBy(viewerId, userProfiles.userId),
  );
}

/**
 * R-62, the safety half (SAF-9): the entry is hidden pending review **and**
 * the viewer is its author — the one person who still sees it, and so the
 * one person who needs telling why nobody else does. The feed renders the
 * marker (129, FEED-6); this is what it asks.
 *
 * `removed` is not "under review": a person has decided, and the author
 * learns that through the content-removed notice instead.
 */
export function isUnderReviewForAuthor(
  entry: { userId: string; moderationStatus: string },
  viewerId: string | undefined,
): boolean {
  return (
    entry.moderationStatus === "hidden_pending_review" &&
    entry.userId === viewerId
  );
}

/**
 * The one `screen_status` a photo may be public with. Named, so every reader
 * gates on the same value.
 */
export const publicPhotoStatus = "pass";

/**
 * The `screen_status` of a photo a copyright takedown is holding (D-130):
 * the one state its owner's reads skip too, since the owner was told it
 * was removed. The Desk's own route still serves it.
 */
export const heldPhotoStatus = "removed";

/**
 * The photo may be shown to someone other than its author: it passed
 * screening. Whether its kit may be shown is the entry's rule, above.
 *
 * Outside `safety`, a read says which photos show with this and
 * `photoItsAuthorSees`, and compares no status of its own
 * (`one-owner-rules.node.test.ts`): three reads that each wrote the comparison
 * came to disagree (#1356).
 */
export function publicPhoto(): SQL {
  return eq(entryPhotos.screenStatus, publicPhotoStatus);
}

/**
 * The photo shows to its own author: whatever screening has said, unless a
 * copyright takedown holds it (`heldPhotoStatus`).
 */
export function photoItsAuthorSees(): SQL {
  return ne(entryPhotos.screenStatus, heldPhotoStatus);
}
