/**
 * Taking back what you posted: an entry, one photo on it, or a run and
 * everything hung on it.
 *
 * **D1 first, the bytes owed.** R2 and D1 cannot be one transaction (law 8c),
 * so every row goes in one `db.batch()` with an `outbox` row owing R2 a
 * reconcile. The fast path clears the bytes straight after; if R2 fails, the
 * delete has still happened and the daily drainer finishes it (law 5). The
 * other order would leave rows naming objects that are gone.
 *
 * Every statement scopes by the runner in SQL, so a list naming someone else's
 * row deletes nothing of theirs.
 *
 * Runs are deleted here and not in `modules/runs`: `ops` imports the runs
 * barrel, so a runs export that reaches the outbox would be an import cycle.
 */
import type { PrimaryCoreDb } from "../../../env";
import { and, eq, inArray, lte, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { BatchItem } from "drizzle-orm/batch";
import type { drizzle } from "drizzle-orm/d1";

import {
  copyrightHolds,
  entryPhotos,
  entryTags,
  imports,
  notifications,
  outfitEntries,
  outfitEntryItems,
  reactions,
  runs,
} from "../../../db/schema-core";
import { WORLD_AUDIENCE } from "../../../lib/contracts";
import { ControlRefusal } from "../../../lib/control-refusal";
import { NotFoundError } from "../../../lib/errors";
import { ulidSchema } from "../../../lib/ids";
import {
  kitCacheTags,
  runnerCacheTag,
  type PurgeTags,
} from "../../../lib/cache-tags";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { gaveUpClear } from "../../ops/gave-up";
import { columnWhere } from "../../../lib/sql/keyed-read";
import { photoKeyKept, runKeysKept } from "../../ops/create-keys";
import {
  type OutboxDebtOf,
  outboxInsert,
  oweOutbox,
  settleOutbox,
  storageHandlers,
} from "../../ops/outbox";
import { captureException } from "../../ops/sentry";
import { owedEmailHandlers } from "../../ops/owed-email";
import { settleOpenReviews, withdrawnUnderReview } from "../../safety/review";
import { screeningDeletes } from "../../safety/screening";
import {
  LIVE_HOLD,
  failsWhileHeld,
  isHeldRefusal,
} from "../../safety/takedowns";
import { manualConditionsHandler } from "../../weather";
import { clearEntryHalves, deleteRunCopies } from "../conditions";

type Db = ReturnType<typeof drizzle>;
export type Report = typeof captureException;
/**
 * What a retraction's fast path settles, keyed by kind.
 */
const settledHere = {
  ...storageHandlers,
  ...owedEmailHandlers,
  manual_conditions_delete: manualConditionsHandler,
};
type Debt = OutboxDebtOf<keyof typeof settledHere>;
export type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

/**
 * `statements` with `kept` ahead of them all (design 232): each keep asks
 * in SQL whether its photo is still under review, so it goes before the
 * review settle that opens a photo's or a kit's statements.
 */
function keeping(statements: Statements, kept: Statements): Statements {
  return [...kept, ...statements];
}

export const photoIdInput = z.object({ photoId: ulidSchema });

export type Scope = "all" | readonly string[];

/**
 * The rows of `table` that are the runner's, in scope and matching `also`
 * if given, as a subquery — never read into memory, so "all" is the same
 * one statement for a runner with ten thousand entries as for one with one.
 */
export function owned(
  db: Db,
  table: typeof outfitEntries | typeof runs,
  userId: string,
  scope: Scope,
  also?: SQL,
) {
  return db
    .select({ id: table.id })
    .from(table)
    .where(
      and(
        eq(table.userId, userId),
        // in-list-bounded -- one id from retractOne, or the entries on that one run; the purge passes "all"
        scope === "all" ? undefined : inArray(table.id, [...scope]),
        also,
      ),
    );
}

/**
 * What deleting these entries writes, for a caller to put in its batch.
 *
 * The order is load-bearing: every statement finds its rows through the
 * entries (and the photos) still being there, so the photo reviews go
 * before the photos and the entries go last. Reports filed against the
 * entries stay — they are what someone said — and the settled review row
 * is what stops the sweep queueing them again.
 */
export function entryStatements(
  db: Db,
  userId: string,
  entries: ReturnType<typeof owned>,
  settledBy: string = userId,
): Statements {
  const photos = db
    .select({ id: entryPhotos.id })
    .from(entryPhotos)
    .where(inArray(entryPhotos.entryId, entries));
  return [
    settleOpenReviews(db, "photo", photos, settledBy),
    settleOpenReviews(db, "entry", entries, settledBy),
    // batch-unguarded -- a kit with no garments has no rows here; like every
    // statement in this list it finds its rows through the entries, which go
    // last
    db
      .delete(outfitEntryItems)
      .where(inArray(outfitEntryItems.entryId, entries)),
    // batch-unguarded -- an entry with no tags has none to delete, and nothing
    // after this reads them
    db.delete(entryTags).where(inArray(entryTags.entryId, entries)),
    // batch-unguarded -- an entry nobody marked Useful has none to delete, and
    // nothing after this reads them
    db.delete(reactions).where(inArray(reactions.entryId, entries)),
    // Before the photos, which are how they are found (design 157).
    screeningDeletes(db, "entry", photos),
    // batch-unguarded -- an entry with no photo has none to delete; its
    // screenings went just before, found through the same photos
    db.delete(entryPhotos).where(inArray(entryPhotos.entryId, entries)),
    // The verdict prompt's row names the entry; the kit reminder's, the run.
    deleteNotificationsAbout(db, userId, entries),
    // Before the entries' delete, which is how their runs are found.
    clearEntryHalves(db, entries),
    // batch-unguarded -- when no entry in scope is the runner's, every
    // statement before this one found nothing either, since each finds its rows
    // through these entries, and the media debt costs one empty listing
    db.delete(outfitEntries).where(inArray(outfitEntries.id, entries)),
  ];
}

function deleteNotificationsAbout(
  db: Db,
  userId: string,
  subjects: ReturnType<typeof owned>,
) {
  // batch-unguarded -- a runner with no notification about these kits or
  // runs has none to delete, and nothing after it reads one
  return db.delete(notifications).where(
    and(
      eq(notifications.userId, userId),
      inArray(notifications.subjectId, subjects),
      // The Desk's notice that it took this down stays: a copyright
      // hold's purge deletes the entry 30 days after telling its author
      // (D-130), and the telling is not undone by it.
      ne(notifications.kind, "content_removed"),
    ),
  );
}

/**
 * One reconcile per entry named, or one for the runner's whole prefix.
 * An entry id that turns out not to be theirs costs one empty listing.
 */
export function mediaDebts(userId: string, scope: Scope): Debt[] {
  return scope === "all"
    ? [oweOutbox({ kind: "entry_media_delete", payload: { userId } })]
    : scope.map((entryId) =>
        oweOutbox({ kind: "entry_media_delete", payload: { userId, entryId } }),
      );
}

type Committed =
  { readonly ok: true } | { readonly ok: false; readonly missed: string };

/**
 * The batch, then the fast path for each debt. Given a `held` check (the
 * runner's own deletes and account deletion's), the batch opens with it, so a
 * live hold refuses the delete as the batch runs.
 *
 * Not `ok` when a `guarded` statement among `statements` missed
 * (`lib/sql/batch-guard.ts`): nothing was written then, and no debt is
 * worked. A batch with no guard lands or throws.
 */
export async function commit(
  db: PrimaryCoreDb,
  statements: Statements,
  debts: readonly Debt[],
  report: Report,
  held?: HeldCheck,
): Promise<Committed> {
  const owed = debts.map((d) => outboxInsert(db, d));
  if (held === undefined) {
    const written = await runGuarded(db, [...statements, ...owed]);
    if (!written.ok) return written;
  } else {
    await batchUnlessHeld(db, held, [...statements, ...owed]);
  }
  for (const debt of debts) await settleOutbox(db, debt, settledHere, report);
  return { ok: true };
}

/**
 * What deleting a runner's kits purges from the edge (design 163): every
 * page of theirs for "all" (account deletion's purge), else each kit's own
 * page and their profile, which lists it. Nothing when no kit goes — a run
 * with no kit had no page. One purge either way, never one per kit.
 */
export function deletionCacheTags(
  userId: string,
  entries: "all" | readonly string[],
): string[] {
  return entries === "all"
    ? [runnerCacheTag(userId)]
    : [...new Set(entries.flatMap((id) => kitCacheTags(userId, id)))];
}

interface Effects {
  readonly report: Report;
  readonly purge: PurgeTags;
  readonly held?: HeldCheck | undefined;
}

/**
 * The frame every scope-taking delete shares: resolve `scope` to the runner's
 * own rows, let `build` read what it needs and say what to write (a batch
 * cannot branch on its own results), commit, then purge the tags it names.
 */
async function retractScoped(
  db: PrimaryCoreDb,
  table: typeof outfitEntries | typeof runs,
  userId: string,
  scope: Scope,
  effects: Effects,
  build: (rows: ReturnType<typeof owned>) => Promise<{
    statements: Statements;
    debts: readonly Debt[];
    tags: readonly string[];
  }>,
): Promise<void> {
  const rows = owned(db, table, userId, scope);
  const { statements, debts, tags } = await build(rows);
  await commit(db, statements, debts, effects.report, effects.held);
  effects.purge(tags);
}

export async function retractEntries(
  db: PrimaryCoreDb,
  userId: string,
  scope: Scope,
  report: Report,
  purge: PurgeTags,
  held?: HeldCheck,
): Promise<void> {
  await retractScoped(
    db,
    outfitEntries,
    userId,
    scope,
    { report, purge, held },
    (entries) => {
      // A photo under review keeps its fingerprint and its record
      // (design 232).
      const photos = inArray(entryPhotos.entryId, entries);
      const kept = withdrawnUnderReview(db, userId, photos);
      return Promise.resolve({
        statements: keeping(entryStatements(db, userId, entries), kept),
        debts: mediaDebts(userId, scope),
        tags: deletionCacheTags(userId, scope),
      });
    },
  );
}

/**
 * The row a single-item delete is about. A missing id and someone else's answer
 * the same "not found": a 403 would confirm the row exists.
 */
async function assertOwned(
  db: Db,
  table: typeof outfitEntries | typeof runs,
  userId: string,
  id: string,
  notFoundMessage: string,
): Promise<void> {
  const [row] = await owned(db, table, userId, [id]).limit(1);
  if (row === undefined) throw new NotFoundError(notFoundMessage);
}

/**
 * One row, the runner's own, then the scoped delete that does the rest.
 */
async function retractOne(
  db: PrimaryCoreDb,
  table: typeof outfitEntries | typeof runs,
  userId: string,
  id: string,
  notFoundMessage: string,
  effects: { readonly report: Report; readonly purge: PurgeTags },
  deleteScoped: ScopedDelete,
  held: HeldCheck,
): Promise<void> {
  await assertOwned(db, table, userId, id, notFoundMessage);
  await deleteScoped(db, userId, [id], effects.report, effects.purge, held);
}

/**
 * SA-L09: what a live copyright hold names stays until the Desk settles
 * it ("Case over", the 30-day purge, a restore). Asked on the runner's own
 * deletes and on account deletion's. The hold's purge and a moderator's Remove
 * use the same statements without it, and check holds by their own rules
 * (`feed/moderation/moderation.ts`).
 */
export interface HeldCheck {
  /**
   * Which kits the delete would take, over `copyright_holds`.
   */
  entries: SQL;
  noun: "kit" | "run" | "photo";
}

/**
 * `statements` in one batch that a live hold on `check`'s kits refuses,
 * as the batch runs rather than from a read before it.
 */
async function batchUnlessHeld(
  db: Db,
  check: HeldCheck,
  statements: Statements,
): Promise<void> {
  const live = and(inArray(copyrightHolds.status, LIVE_HOLD), check.entries);
  try {
    await db.batch([failsWhileHeld(db, live), ...statements]);
  } catch (error: unknown) {
    if (!isHeldRefusal(error)) throw error;
    throw new ControlRefusal(
      `This ${check.noun} is held while a copyright claim is settled, so it can't be deleted yet.`,
    );
  }
}

/**
 * `retractEntries` or `deleteRuns`: a runner's rows in a scope, deleted.
 *
 * Every delete here takes its purge from the caller, with no default: a
 * runner's own delete hands in the purge counted against them
 * (`purgePublicPagesFor`), and only a system path, such as the account
 * purge, hands in the uncounted one (`test/architecture/runner-purges.test.ts`).
 */
type ScopedDelete = (
  db: PrimaryCoreDb,
  userId: string,
  scope: Scope,
  report: Report,
  purge: PurgeTags,
  held: HeldCheck,
) => Promise<void>;

/**
 * `retractOne`, fixed to one table, message, scoped delete and hold check.
 */
function retractOneOf(
  table: typeof outfitEntries | typeof runs,
  notFoundMessage: string,
  deleteScoped: ScopedDelete,
  heldOf: (id: string) => HeldCheck,
): (
  db: PrimaryCoreDb,
  userId: string,
  id: string,
  report: Report,
  purge: PurgeTags,
) => Promise<void> {
  return (db, userId, id, report, purge) =>
    retractOne(
      db,
      table,
      userId,
      id,
      notFoundMessage,
      { report, purge },
      deleteScoped,
      heldOf(id),
    );
}

/**
 * One entry, the runner's own. A missing entry and somebody else's answer
 * the same "not found" — a 403 would confirm the entry exists.
 */
export const retractEntry = retractOneOf(
  outfitEntries,
  "entry not found",
  retractEntries,
  (entryId) => ({ entries: eq(copyrightHolds.entryId, entryId), noun: "kit" }),
);

/**
 * The one entry photo a condition picks out, with the entry it is on and
 * that entry's owner and audience: the runner's own delete scopes it to them, and the
 * Desk's Clear photo to the photo still pending. The condition may name
 * `entryPhotos` and `outfitEntries` columns.
 */
export async function entryPhotoWhere(db: Db, condition: SQL | undefined) {
  const [photo] = await db
    .select({
      entryId: entryPhotos.entryId,
      ownerId: outfitEntries.userId,
      audience: outfitEntries.audience,
    })
    .from(entryPhotos)
    .innerJoin(outfitEntries, eq(outfitEntries.id, entryPhotos.entryId))
    .where(condition)
    .limit(1);
  return photo;
}

/**
 * One photo off one of the runner's entries. The row goes with its open
 * review, and the entry's prefix is owed a reconcile, which deletes this
 * object and keeps the photos still named. On a PUBLIC kit, its page is
 * purged, and with it the photo's public copy (design 163 step 8); a kit
 * that is not PUBLIC has neither.
 */
export async function deleteEntryPhoto(
  db: PrimaryCoreDb,
  userId: string,
  photoId: string,
  report: Report,
  purge: PurgeTags,
): Promise<void> {
  const photo = await entryPhotoWhere(
    db,
    and(eq(entryPhotos.id, photoId), eq(outfitEntries.userId, userId)),
  );
  if (photo === undefined) throw new NotFoundError("photo not found");
  // A photo under review keeps its fingerprint and its record (design
  // 232), asked in the batch.
  const kept = withdrawnUnderReview(db, userId, eq(entryPhotos.id, photoId));
  await commit(
    db,
    keeping(photoDeletion(db, photoId, userId), kept),
    mediaDebts(userId, [photo.entryId]),
    report,
    { entries: eq(copyrightHolds.entryId, photo.entryId), noun: "photo" },
  );
  if (photo.audience === WORLD_AUDIENCE) {
    purge(kitCacheTags(userId, photo.entryId));
  }
}

/**
 * One photo's rows, whoever takes it off: its open review settled by
 * `settledBy`, what the screener said of it, and the photo itself — the
 * runner's own delete, a moderator's Remove, and the Desk's Clear photo
 * on a file that is missing (D-157). The bytes are the caller's debt.
 *
 * Given `asRead`, the photo goes only while it still stands as its
 * caller read it, and otherwise the whole batch rolls back and
 * `runGuarded` answers with the label: nothing of it is written.
 */
export function photoDeletion(
  db: Db,
  photoId: string,
  settledBy: string,
  asRead?: { readonly where: SQL; readonly label: string },
): Statements {
  const settle: Statements = [
    settleOpenReviews(db, "photo", [photoId], settledBy),
    screeningDeletes(db, "entry", [photoId]),
    // Its upload's key outlives it (design 321), read off the row first.
    photoKeyKept(db, photoId),
  ];
  if (asRead === undefined) {
    return [
      ...settle,
      db.delete(entryPhotos).where(eq(entryPhotos.id, photoId)),
    ];
  }
  const gone = db
    .delete(entryPhotos)
    .where(and(eq(entryPhotos.id, photoId), asRead.where));
  return [...settle, ...guarded(db, gone, asRead.label)];
}

function uploadsOf(userId: string, ownedRuns: ReturnType<typeof owned>) {
  return and(eq(imports.userId, userId), inArray(imports.runId, ownedRuns));
}

/**
 * What deleting these runs writes: their entries with everything on them, then
 * the rows that name the runs, and the runs last.
 */
function runStatements(
  db: Db,
  userId: string,
  ownedRuns: ReturnType<typeof owned>,
  theirEntries: ReturnType<typeof owned>,
  kept: readonly BatchItem<"sqlite">[],
): Statements {
  return [
    ...keeping(
      entryStatements(db, userId, theirEntries),
      withdrawnUnderReview(
        db,
        userId,
        inArray(entryPhotos.entryId, theirEntries),
      ),
    ),
    deleteNotificationsAbout(db, userId, ownedRuns),
    // Before the upload rows and the runs they read go.
    ...kept,
    // The Desk's gave-up rows for these runs and their uploads go in the
    // batch that deletes them, so none outlives what it names.
    gaveUpClear(db, "weather", ownedRuns),
    gaveUpClear(
      db,
      "import",
      db
        .select({ id: imports.id })
        .from(imports)
        .where(uploadsOf(userId, ownedRuns)),
    ),
    // batch-unguarded -- a run logged by hand has no upload row, and nothing
    // after this reads one
    db.delete(imports).where(uploadsOf(userId, ownedRuns)),
    deleteRunCopies(db, ownedRuns),
    // batch-unguarded -- when no run in scope is the runner's, every statement
    // before this one found nothing either, since each finds its rows through
    // these runs
    db.delete(runs).where(inArray(runs.id, ownedRuns)),
  ];
}

/**
 * Deletes a runner's runs, all or the ones named, with everything hung on them:
 * the entries, the uploaded run file (a track is the route from the runner's
 * door), and a runner-set band, which is in `DIALED_WEATHER`, out of any
 * batch's reach here (law 8c), so each run named is owed a
 * `manual_conditions_delete`.
 *
 * "All" owes neither a band nor a run file: only account deletion asks for it,
 * and it clears both itself.
 *
 * Reads go first, because a batch cannot branch on its own results. The bands
 * owed are read from the runner's own runs: a band is found by run id alone, so
 * someone else's id must never be owed one.
 */
export async function deleteRuns(
  db: PrimaryCoreDb,
  userId: string,
  scope: Scope,
  report: Report,
  purge: PurgeTags,
  held?: HeldCheck,
): Promise<void> {
  const effects = { report, purge, held };
  await retractScoped(db, runs, userId, scope, effects, async (ownedRuns) => {
    const uploads =
      scope === "all"
        ? []
        : await db
            .select({ key: imports.r2Key })
            .from(imports)
            .where(uploadsOf(userId, ownedRuns));
    // Every entry hangs on a run of the same runner's, so "all runs" is
    // "all entries" — and saying so keeps the statement to one parameter,
    // where a list of every id would pass D1's hundred-parameter cap for
    // anyone who has logged a hundred runs.
    const entryScope: Scope =
      scope === "all"
        ? "all"
        : await columnWhere(
            db,
            outfitEntries,
            outfitEntries.id,
            and(
              eq(outfitEntries.userId, userId),
              inArray(outfitEntries.runId, ownedRuns),
            ),
          );
    const bandRuns = scope === "all" ? [] : await ownedRuns;
    const theirEntries = owned(db, outfitEntries, userId, entryScope);
    // The runs' keys, and their uploads', outlive the runs named (design
    // 325). "All" is the account purge's, which forgets the runner: no key
    // naming them may survive it, so it keeps none.
    const kept = scope === "all" ? [] : runKeysKept(db, userId, ownedRuns);
    return {
      statements: runStatements(db, userId, ownedRuns, theirEntries, kept),
      debts: [
        ...mediaDebts(userId, entryScope),
        ...uploads.map((upload) =>
          oweOutbox({
            kind: "import_file_delete",
            payload: { userId, key: upload.key },
          }),
        ),
        ...bandRuns.map((run) =>
          oweOutbox({
            kind: "manual_conditions_delete",
            payload: { userId, runId: run.id },
          }),
        ),
      ],
      tags: deletionCacheTags(userId, entryScope),
    };
  });
}

/**
 * Deletes the runner's runs whose id is at most `lastRunId`, with everything on
 * them, for account deletion, which works a page at a time. It owes nothing:
 * the purge clears the bands and the run-file prefix itself, and its final
 * `deleteRuns(…, "all")` owes the media prefix and makes the one edge purge.
 */
export async function deleteRunsThrough(
  db: PrimaryCoreDb,
  userId: string,
  lastRunId: string,
  report: Report,
  purge: PurgeTags,
  held?: HeldCheck,
): Promise<void> {
  const ownedRuns = owned(db, runs, userId, "all", lte(runs.id, lastRunId));
  const theirEntries = owned(
    db,
    outfitEntries,
    userId,
    "all",
    inArray(outfitEntries.runId, ownedRuns),
  );
  // The purge's: it forgets the runner, so it keeps no key of theirs.
  const statements = runStatements(db, userId, ownedRuns, theirEntries, []);
  await commit(db, statements, [], report, held);
  purge(deletionCacheTags(userId, "all"));
}

export const deleteRun = retractOneOf(
  runs,
  "run not found",
  deleteRuns,
  (runId) => ({
    entries: sql`${copyrightHolds.entryId} in (select ${outfitEntries.id} from ${outfitEntries} where ${outfitEntries.runId} = ${runId})`,
    noun: "run",
  }),
);
