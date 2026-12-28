/**
 * The suspected-CSAM quarantine's record (D-70): `quarantined_content`.
 * What it preserves is never rewritten, and only an admin lists it; a
 * report and a purge's claim move only its clock and report fields.
 *
 * The rows a quarantine deletes are copied here in the same batch, so no
 * read anywhere has to remember a filter, and they still exist for the
 * owner's report to NCMEC's CyberTipline. Kept a year after the
 * quarantine, or after that report when later (`recordNcmecReport`).
 */
import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import { z } from "zod";

import { session, user } from "../../../db/schema-auth";
import {
  moderationActions,
  quarantinedContent,
  userProfiles,
} from "../../../db/schema-core";
import { env, primaryCoreDb, type PrimaryCoreDb } from "../../../env";
import {
  entryPhotoPrefix,
  quarantineKeyFor,
} from "../../../lib/entry-photo-key";
import { garmentPhotoPrefix } from "../../../lib/garment-photo-key";
import { newUlid } from "../../../lib/ids";
import {
  COUNT_MAX,
  listUpTo,
  OBJECT_KEY_MAX,
  textUpTo,
} from "../../../lib/sized";
import { nowSeconds } from "../../../lib/now";
import { deleteKeys } from "../../../lib/sql/r2-delete";
import { changedSinceLoaded } from "../../../lib/seen-revision";

import { moderationActionInsertWhere, requireAdmin } from "../rules";

type Db = ReturnType<typeof drizzle>;

/**
One year, the preservation the owner set (D-70).
*/
export const QUARANTINE_RETENTION_SECONDS = 365 * 24 * 60 * 60;

export type QuarantineRecord = Omit<
  typeof quarantinedContent.$inferInsert,
  "id" | "retainUntil"
>;

/**
 * The row, as a statement for the caller's batch — the same batch as the
 * deletes it preserves, so the rows are never gone without their copy.
 */
export function quarantineInsert(db: Db, record: QuarantineRecord) {
  return db.insert(quarantinedContent).values({
    id: newUlid(),
    ...record,
    retainUntil: record.quarantinedAt + QUARANTINE_RETENTION_SECONDS,
  });
}

/**
 * Who uploaded it, as their account stands now, as JSON for the record's
 * `uploader_snapshot`: the context 18 U.S.C. §2258A(h)(2) asks a provider
 * to preserve with a report. Copied because a ban, the session sweep and
 * the account purge would each delete it before the report's year was
 * out; the record has no foreign key, so none of them touches it.
 *
 * **Never a session's token**, which is a credential. Read before the
 * quarantine's batch, which cannot read for itself; an account already
 * gone gives no email, username or sessions. The session limit is the most
 * an account keeps (`auth/session-cap.ts`).
 */
export async function uploaderContextOf(
  db: Db,
  uploaderId: string,
): Promise<string> {
  const [account, profile, sessions] = await db.batch([
    db
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; uploaderContextOf reads one uploader's account, profile and sessions for a quarantine record, each table once
      .select({ email: user.email, createdAt: user.createdAt })
      // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; uploaderContextOf reads one uploader's account, profile and sessions for a quarantine record, each table once
      .from(user)
      .where(eq(user.id, uploaderId)),
    db
      .select({ username: userProfiles.username })
      .from(userProfiles)
      .where(eq(userProfiles.userId, uploaderId)),
    // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; uploaderContextOf reads one uploader's account, profile and sessions for a quarantine record, each table once
    db
      .select({
        createdAt: session.createdAt,
        // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; uploaderContextOf reads one uploader's account, profile and sessions for a quarantine record, each table once
        updatedAt: session.updatedAt,
        // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; uploaderContextOf reads one uploader's account, profile and sessions for a quarantine record, each table once
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
      })
      .from(session)
      .where(eq(session.userId, uploaderId))
      .orderBy(desc(session.createdAt), desc(session.id))
      .limit(SNAPSHOT_SESSIONS),
  ]);
  // An absent field is left out of the JSON, which says "not found".
  return JSON.stringify({
    email: account[0]?.email,
    accountCreatedAt: account[0]?.createdAt,
    username: profile[0]?.username,
    sessions,
  });
}

export const QUARANTINE_PAGE = 100;

export const SNAPSHOT_SESSIONS = 50;

/**
 * What is in quarantine, for an admin only: anyone else is refused before
 * anything is read.
 *
 * Records still owed their report come first, so newer ones never push
 * them off the page. The two snapshots are left out: they are the content
 * itself, which has no business in a page's loader data.
 */
export async function quarantinedContentFor(db: Db, viewerId: string) {
  requireAdmin(viewerId);
  return db
    .select({
      id: quarantinedContent.id,
      subjectType: quarantinedContent.subjectType,
      subjectId: quarantinedContent.subjectId,
      uploaderId: quarantinedContent.uploaderId,
      entryId: quarantinedContent.entryId,
      quarantinedAt: quarantinedContent.quarantinedAt,
      retainUntil: quarantinedContent.retainUntil,
      ncmecReportedAt: quarantinedContent.ncmecReportedAt,
      ncmecReportId: quarantinedContent.ncmecReportId,
    })
    .from(quarantinedContent)
    .orderBy(
      desc(sql`${quarantinedContent.ncmecReportedAt} is null`),
      desc(quarantinedContent.quarantinedAt),
    )
    .limit(QUARANTINE_PAGE);
}

/**
 * How many records are in quarantine, for Review's head beside the page
 * `quarantinedContentFor` lists — for an admin only, refused as it is.
 */
export async function quarantineCount(
  db: Db,
  viewerId: string,
): Promise<number> {
  requireAdmin(viewerId);
  return db.$count(quarantinedContent);
}

export type QuarantineSummary = Awaited<
  ReturnType<typeof quarantinedContentFor>
>[number];

/**
 * The operator's record that a quarantine was reported to NCMEC (C12).
 * `reportId` is CyberTipline's id for the report, when they have it.
 */
export interface NcmecReport {
  readonly recordId: string;
  readonly reportId?: string | undefined;
  /**
   * When the Desk showed the record reported, or `null` for not yet
   * (#1406): the recording lands only on the record as it was shown.
   */
  readonly seenReportedAt: number | null;
  /**
   * The report number the Desk showed with it, or `null` for none: a
   * correction keeps the first time, so the number is what tells one
   * correction from the next.
   */
  readonly seenReportId: string | null;
}

/**
 * Record that a quarantined record was reported to NCMEC, now.
 *
 * A CyberTipline report is a request to preserve its contents for a year
 * after it (18 U.S.C. §2258A(h)(1)), so `retain_until` becomes the later
 * of what it was and a year past the report, never earlier.
 *
 * The first recording is the report time: a later one, to add or correct
 * the report id, keeps it and so moves nothing. It is the moment of
 * recording, not a typed time, so the year ends no earlier than the
 * report's would. One statement sets both, so they never disagree:
 * SQLite reads every column in `SET` as it stood before the update.
 *
 * Each recording writes its own audit row in the same batch, so every
 * report id given is kept with who gave it.
 */
export async function recordNcmecReport(
  db: PrimaryCoreDb,
  viewerId: string,
  report: NcmecReport,
  now = nowSeconds(),
) {
  requireAdmin(viewerId);
  const [record] = await db
    .select({
      subjectType: quarantinedContent.subjectType,
      subjectId: quarantinedContent.subjectId,
      uploaderId: quarantinedContent.uploaderId,
    })
    .from(quarantinedContent)
    .where(eq(quarantinedContent.id, report.recordId));
  if (record === undefined) return { outcome: "gone" } as const;
  const reportedAt = sql<number>`coalesce(${quarantinedContent.ncmecReportedAt}, ${now})`;
  const asShown = recordAsShown(report);
  const [, recorded, [stands]] = await db.batch([
    // First, so it reads the record as the press found it.
    ncmecReportAudit(db, viewerId, report, record, asShown),
    // batch-unguarded -- a miss is a record recorded since the page
    // loaded, which the read after it answers: a retry or a refusal
    db
      .update(quarantinedContent)
      .set({
        ncmecReportedAt: reportedAt,
        retainUntil: sql<number>`max(${quarantinedContent.retainUntil}, ${reportedAt} + ${QUARANTINE_RETENTION_SECONDS})`,
        // Given, it replaces what was there, so a mistyped id can be
        // corrected; omitted, it leaves it, as drizzle sets no column whose
        // value is `undefined`. Every id given stays in its audit row.
        ncmecReportId: report.reportId,
      })
      .where(asShown)
      .returning({ one: sql<number>`1` }),
    db
      .select({
        ncmecReportedAt: quarantinedContent.ncmecReportedAt,
        ncmecReportId: quarantinedContent.ncmecReportId,
        retainUntil: quarantinedContent.retainUntil,
      })
      .from(quarantinedContent)
      .where(eq(quarantinedContent.id, report.recordId)),
  ]);
  if (stands === undefined) return { outcome: "gone" } as const;
  // Recorded since the page loaded: a retry finds its own number there
  // and is done; anything else is a press on a record nobody showed.
  if (
    recorded.length === 0 &&
    (stands.ncmecReportId ?? undefined) !== report.reportId
  ) {
    throw changedSinceLoaded();
  }
  return { outcome: "recorded", ...stands } as const;
}

/**
 * The record as the Desk showed it: by its id, reported when it showed
 * it under the number it showed, or not yet.
 */
function recordAsShown(report: NcmecReport) {
  const { ncmecReportedAt, ncmecReportId } = quarantinedContent;
  return and(
    eq(quarantinedContent.id, report.recordId),
    sql`${ncmecReportedAt} is ${report.seenReportedAt} and ${ncmecReportId} is ${report.seenReportId}`,
  );
}

/**
 * The audit row of one recording, in its batch, with the report id given
 * (empty when none) as its reason. Written only while the record is as the
 * Desk showed it, so a repeat, or a record purged since the read, records
 * nothing.
 */
function ncmecReportAudit(
  db: Db,
  viewerId: string,
  report: NcmecReport,
  record: Pick<
    typeof quarantinedContent.$inferSelect,
    "subjectType" | "subjectId" | "uploaderId"
  >,
  asShown: SQL | undefined,
) {
  return moderationActionInsertWhere(
    db,
    {
      actorId: viewerId,
      action: "ncmec_report",
      subjectType: record.subjectType,
      subjectId: record.subjectId,
      subjectOwnerId: record.uploaderId,
      reason: report.reportId ?? "",
    },
    sql`exists (select 1 from ${quarantinedContent} where ${asShown})`,
  );
}

/**
 * What the quarantine records keep out of the photo backup
 * (`backUpMedia`): each record's `preserved_key` without the quarantine
 * prefix. The audit row holding it stays while its record does
 * (`retention.ts`).
 *
 * A key not under its uploader's own photos names nothing: a backup delete
 * that trusted the column could be pointed at another runner's copies.
 * Read from the primary, so a record that has just landed is in it.
 */
export async function quarantinedScopes(): Promise<string[]> {
  const rows = await primaryCoreDb()
    .select({
      preservedKey: moderationActions.preservedKey,
      uploaderId: quarantinedContent.uploaderId,
    })
    .from(quarantinedContent)
    .innerJoin(
      moderationActions,
      eq(moderationActions.id, quarantinedContent.moderationActionId),
    );
  const root = quarantineKeyFor("");
  const scopes: string[] = [];
  for (const { preservedKey, uploaderId } of rows) {
    const ownRoots = [
      entryPhotoPrefix(uploaderId),
      garmentPhotoPrefix(uploaderId),
    ].map((prefix) => quarantineKeyFor(prefix));
    const isOwn = (key: string) =>
      ownRoots.some((ownRoot) => key.startsWith(ownRoot));
    if (preservedKey !== null && isOwn(preservedKey)) {
      scopes.push(preservedKey.slice(root.length));
    }
  }
  return scopes;
}

/**
 * The most records one purge takes. The purge rides the daily digest, and
 * a year's quarantines expire a few a day at most, so a backlog past this
 * is finished on the following days rather than in one long firing.
 */
export const QUARANTINE_PURGE_CAP = 50;

/**
 * How far a claim moves a record's `retain_until` on: the lease that keeps
 * an overlapping purge off it, and when a failed one may be tried again.
 * Never earlier than it was, so a claim cannot make evidence go early.
 *
 * Half the daily interval, not a whole one: firings reach the purge at
 * varying times, so a 24h lease could outlast the next day's and skip it.
 */
export const QUARANTINE_PURGE_LEASE_SECONDS = 12 * 60 * 60;

/**
 * What `photos_snapshot` must say for a purge to know which copies are
 * owed a delete: each photo's `preservedKey`, where the quarantine copied
 * it — absent for a photo whose object was already gone.
 */
const photosSnapshotSchema = listUpTo(
  z.object({ preservedKey: textUpTo(OBJECT_KEY_MAX).optional() }),
  COUNT_MAX,
);

/**
 * A record's snapshot read back: the copies it names, or what is wrong
 * with it. Not JSON and the wrong shape are named apart because they point
 * at different culprits, and the name is what reaches Sentry.
 */
export type SnapshotKeys =
  | { readonly ok: true; readonly keys: string[] }
  | { readonly ok: false; readonly problem: string };

/**
 * The copies a record's snapshot names. Only keys under the quarantine
 * prefix: the snapshot is JSON in a table, and a purge that trusted it
 * could be pointed at a runner's live photo. Never throws.
 */
export function preservedKeysOf(snapshot: string): SnapshotKeys {
  let decoded: unknown;
  try {
    decoded = JSON.parse(snapshot);
  } catch {
    return { ok: false, problem: "not JSON" };
  }
  const parsed = photosSnapshotSchema.safeParse(decoded);
  if (!parsed.success) return { ok: false, problem: "not a list of photos" };
  const prefix = quarantineKeyFor("");
  return {
    ok: true,
    keys: parsed.data.flatMap((photo) =>
      photo.preservedKey?.startsWith(prefix) === true ? photo.preservedKey : [],
    ),
  };
}

export interface QuarantinePurge {
  readonly purged: number;
  /**
   * What this run could not finish, with why, for the caller to report
   * (law 6). By a record's id: its delete failed or its snapshot could not
   * be read, and it is due again when its lease passes; or it went and its
   * copies did not, which are the sweep's now. `unlisted-copies` is the
   * sweep itself, which runs again the next day.
   */
  readonly failed: readonly { readonly id: string; readonly error: unknown }[];
}

/**
 * The records whose year is up, oldest first, with the `retain_until`
 * each was read at — the value its claim compares against.
 */
export async function dueQuarantine(db: Db, now: number) {
  return db
    .select({
      id: quarantinedContent.id,
      retainUntil: quarantinedContent.retainUntil,
    })
    .from(quarantinedContent)
    .where(lte(quarantinedContent.retainUntil, now))
    .orderBy(asc(quarantinedContent.retainUntil))
    .limit(QUARANTINE_PURGE_CAP);
}

/**
 * Claim, then work (law 2): each due record is claimed by a
 * compare-and-swap on the `retain_until` it was read at, moving it a lease
 * on, so a purge that overlaps this one — having read the same value —
 * finds it moved and claims nothing. One batch for one round trip; each
 * claim stands alone. Returns the records this call claimed.
 */
export async function claimQuarantine(
  db: Db,
  due: readonly { id: string; retainUntil: number }[],
  now: number,
) {
  const [first, ...rest] = due.map((row) =>
    // batch-unguarded -- each claim stands alone: a record an overlapping purge
    // moved first comes back empty, and only the records that come back are
    // purged (law 2)
    db
      .update(quarantinedContent)
      .set({ retainUntil: now + QUARANTINE_PURGE_LEASE_SECONDS })
      .where(
        and(
          eq(quarantinedContent.id, row.id),
          eq(quarantinedContent.retainUntil, row.retainUntil),
        ),
      )
      .returning({
        id: quarantinedContent.id,
        photosSnapshot: quarantinedContent.photosSnapshot,
      }),
  );
  if (first === undefined) return [];
  const claimed = await db.batch([first, ...rest]);
  return claimed.flat();
}

/**
 * The year is up: delete a quarantine's record, then the copies it names
 * that no other record lists. Nobody is told (D-70).
 *
 * The record goes only while its `retain_until` is still the lease this
 * purge set, so a report recorded after the claim keeps the record and
 * every copy it lists.
 *
 * A copy whose delete fails is then listed by no record, and
 * `sweepUnlistedCopies` takes it once its grace is up (law 8c: the copy
 * itself is the marker). The `moderation_actions` row stays: it holds none
 * of the content.
 */
export async function purgeExpiredQuarantine(
  db: Db,
  media: Pick<R2Bucket, "delete" | "list"> = env.MEDIA,
  now = nowSeconds(),
): Promise<QuarantinePurge> {
  const lease = now + QUARANTINE_PURGE_LEASE_SECONDS;
  const claimed = await claimQuarantine(db, await dueQuarantine(db, now), now);
  const failed: { id: string; error: unknown }[] = [];
  let purged = 0;
  for (const record of claimed) {
    try {
      purged += await purgeClaimed(db, media, record, lease);
    } catch (error) {
      failed.push({ id: record.id, error });
    }
  }
  failed.push(...(await sweepUnlistedCopies(media, now)));
  return { purged, failed };
}

/**
 * One claimed record: its copies' keys read from the claim, the record
 * deleted while it still holds this claim's lease, then the copies it
 * listed that no record lists now. Says how many records it deleted: 1,
 * or 0 for one reported since the claim. Throws for a snapshot it cannot
 * read, keeping the record.
 */
async function purgeClaimed(
  db: Db,
  media: Pick<R2Bucket, "delete">,
  record: { id: string; photosSnapshot: string },
  lease: number,
): Promise<number> {
  const read = preservedKeysOf(record.photosSnapshot);
  if (!read.ok) {
    throw new Error(`quarantine snapshot unreadable: ${read.problem}`);
  }
  const deleted = await db
    .delete(quarantinedContent)
    .where(
      and(
        eq(quarantinedContent.id, record.id),
        eq(quarantinedContent.retainUntil, lease),
      ),
    )
    .returning({ id: quarantinedContent.id });
  if (deleted.length === 0) return 0;
  const unlisted = await copiesNoRecordLists(read.keys);
  await deleteKeys(media, unlisted);
  return 1;
}

/**
 * The retention, in days, of the R2 lock rule on the quarantine prefix
 * (`docs/deployment.md`, "Lock `quarantine/`"); a test reads the runbook's
 * number against this one.
 */
export const QUARANTINE_LOCK_DAYS = 365;

/**
 * How long a copy no record lists is kept after R2 says it was written:
 * the lock's retention and a day more.
 */
export const QUARANTINE_UNLISTED_GRACE_SECONDS =
  (QUARANTINE_LOCK_DAYS + 1) * 24 * 60 * 60;

/**
 * The most pages of the quarantine prefix one firing lists, at
 * `SWEEP_PAGE` objects a page. A prefix longer than that is reported,
 * not swept further.
 */
export const QUARANTINE_SWEEP_PAGES = 20;

const SWEEP_PAGE = 100;

/**
 * Deletes the copies under the quarantine prefix that no record lists and
 * that are older than the grace: a quarantine whose batch failed or was
 * refused, or a purge whose copy delete failed. Never throws; what went
 * wrong comes back as `unlisted-copies`.
 */
async function sweepUnlistedCopies(
  media: Pick<R2Bucket, "delete" | "list">,
  now: number,
): Promise<QuarantinePurge["failed"]> {
  const writtenBy = now - QUARANTINE_UNLISTED_GRACE_SECONDS;
  try {
    let cursor: string | undefined;
    for (let page = 0; page < QUARANTINE_SWEEP_PAGES; page += 1) {
      const listed = await media.list({
        prefix: quarantineKeyFor(""),
        limit: SWEEP_PAGE,
        ...(cursor !== undefined && { cursor }),
      });
      const old = listed.objects
        .filter((object) => object.uploaded.getTime() / 1000 <= writtenBy)
        .map((object) => object.key);
      const unlisted = await copiesNoRecordLists(old);
      await deleteKeys(media, unlisted);
      if (!listed.truncated) return [];
      cursor = listed.cursor;
    }
    throw new Error(`more copies than ${String(QUARANTINE_SWEEP_PAGES)} pages`);
  } catch (error: unknown) {
    return [{ id: "unlisted-copies", error }];
  }
}

/**
 * Of these copies, the ones no record lists, read from the primary. Every
 * quarantine of a subject copies its photos under the same keys, so a
 * copy a record lists is that record's, and stays. A record lists a copy
 * when its snapshot holds the copy's key as a JSON string.
 */
export async function copiesNoRecordLists(
  copies: readonly string[],
): Promise<string[]> {
  const db = primaryCoreDb();
  const snapshot = quarantinedContent.photosSnapshot;
  const [first, ...rest] = copies.map((key) =>
    db
      .select({ id: quarantinedContent.id })
      .from(quarantinedContent)
      .where(sql`instr(${snapshot}, ${JSON.stringify(key)}) > 0`)
      .limit(1),
  );
  if (first === undefined) return [];
  const listed = await db.batch([first, ...rest]);
  return listed.flatMap((rows, index) =>
    rows.length > 0 ? [] : copies.slice(index, index + 1),
  );
}
