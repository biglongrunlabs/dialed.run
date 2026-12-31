/**
 * Import intake: the raw upload to R2, its `imports` row, and the parse job.
 * The R2 key carries the file extension, which is how the consumer picks a
 * parser.
 */

import { and, eq, sql } from "drizzle-orm";

import type { PrimaryCoreDb } from "../../../env";
import { imports, runs } from "../../../db/schema-core";
import { importFileKeyFor } from "../../../lib/import-file-key";
import { isWithinRateLimit } from "../../ops/limits";
import {
  answeredRow,
  keyRow,
  keyedRow,
  keyedTarget,
} from "../../ops/create-keys";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { hasRowWhere } from "../../../lib/sql/keyed-read";
import {
  ImportUploadError,
  UPLOAD_REFUSALS,
  UPLOADS_PER_DAY,
  checkUpload,
} from "../upload-limits";
import { newUlid } from "../../../lib/ids";
import type { CoreDb } from "../core-db";
import { importJob, type ImportJob } from "../queue-messages";
import { summaryOfRun } from "../service";
import type { RunSummary } from "../service";
import type { ImportOutcomeInput } from "../inputs";
import { nowSeconds } from "../../../lib/now";

/**
 * Re-exported from `../upload-limits`, which a route can import without
 * reaching this file's database imports.
 */
export { ImportUploadError, MAX_IMPORT_BYTES } from "../upload-limits";

export type ImportRow = typeof imports.$inferSelect;

export interface ImportsQueueProducer {
  send(message: ImportJob): Promise<unknown>;
}

export interface StartImportInput {
  userId: string;
  filename: string;
  bytes: ArrayBuffer;
  idempotencyKey?: string | undefined;
  /**
  The Garmin activity the bytes were fetched for (plan 160).
  */
  garminActivityId?: string | undefined;
}

/**
Sentry's `captureException`, handed in by the caller, so a test can pass
its own.
*/
export type ReportException = (
  error: unknown,
  context: Record<string, string>,
) => void;

/**
Validates the file, writes the raw bytes to R2, records the `imports` row,
and enqueues the parse job. A file is refused here, with an
`ImportUploadError`, only for its size, its extension or being empty; one
that might not parse is taken, and fails on its row.
*/
export async function startImport(
  db: PrimaryCoreDb,
  importBucket: R2Bucket,
  queue: ImportsQueueProducer,
  input: StartImportInput,
  report: ReportException,
): Promise<{ importId: string }> {
  // The well refuses the same file by the same rule before sending it;
  // this is the guarantee behind that courtesy.
  const check = checkUpload({
    name: input.filename,
    size: input.bytes.byteLength,
  });
  if (!check.ok) throw new ImportUploadError(check.problem);
  const { extension } = check;

  // R2, the row and the queue: nothing spans them (law 8c). A row stuck
  // `pending` is re-dispatched by the daily digest, so a failed send costs a
  // delay, not the upload. No bucket rule expires an object no row names, so a
  // failed insert takes its object back, one attempt (law 3); one a dead Worker
  // leaves goes with the account's purge, which lists the runner's prefix.
  //
  // A repeat answers with its own import (law 8b), checked before the R2 put,
  // the expensive half.
  const existing = await repeatOf(db, input);
  if (existing !== undefined) return { importId: existing };

  const importId = newUlid();
  const r2Key = importFileKeyFor(input.userId, importId, extension);
  await importBucket.put(r2Key, input.bytes);

  const takeBack = async () => {
    try {
      await importBucket.delete(r2Key);
    } catch (deleteError) {
      // The insert's failure, or the twin's answer, is the one the runner
      // is owed; a delete that fails too leaves the object for the purge,
      // as above, and is reported so the stray file is known (law 7: ids,
      // never the bytes).
      report(deleteError, {
        surface: "import-orphan-delete",
        userId: input.userId,
        importId,
      });
    }
  };
  let twin: string | undefined;
  try {
    twin = await insertedImport(db, input, { id: importId, r2Key });
  } catch (error) {
    // An error can come back for a batch that landed, its answer lost on
    // the way: then the row names this file, a retry answers that import,
    // and the file stays for it. Only a file no row names goes.
    if (
      !(await hasRowWhere(db, imports, imports.id, eq(imports.id, importId)))
    ) {
      await takeBack();
    }
    throw error;
  }
  if (twin !== undefined) {
    // A copy of this press made its import first: this one's file goes,
    // and the twin's import answers.
    await takeBack();
    return { importId: twin };
  }

  await queue.send(importJob(importId));

  return { importId };
}

/**
 * A failed import of the same Garmin activity lets go of it, so the
 * activity's one place goes to the import being made (#2273). It made no
 * run, and it would otherwise answer every later press with its failure.
 * The cost, accepted: should the Desk retry the failed one after this and
 * it land, its run says it came from a file, with no Garmin credit.
 */
function releasedActivity(
  db: PrimaryCoreDb,
  input: Readonly<Pick<StartImportInput, "userId" | "garminActivityId">>,
) {
  if (input.garminActivityId === undefined) return [];
  return [
    // batch-unguarded -- most activities have no failed import, and one still running keeps its place: the insert's unique index then refuses
    db
      .update(imports)
      .set({ garminActivityId: sql`NULL` })
      .where(
        and(
          eq(imports.userId, input.userId),
          eq(imports.garminActivityId, input.garminActivityId),
          eq(imports.status, "failed"),
        ),
      ),
  ];
}

/**
 * The import's row, with its key's own row first in the batch when it has
 * one (kind `run_import`, design 325), so the key outlives the import and
 * a copy racing past the read above makes nothing. The id of the import a
 * copy made first, when one did; nothing when this one landed.
 */
async function insertedImport(
  db: PrimaryCoreDb,
  input: Omit<StartImportInput, "bytes" | "filename">,
  row: Readonly<{ id: string; r2Key: string }>,
): Promise<string | undefined> {
  const insert = db.insert(imports).values({
    id: row.id,
    userId: input.userId,
    r2Key: row.r2Key,
    idempotencyKey: input.idempotencyKey,
    garminActivityId: input.garminActivityId,
    status: "pending",
    createdAt: nowSeconds(),
  });
  if (input.idempotencyKey === undefined) {
    await insert;
    return undefined;
  }
  const keyed = {
    userId: input.userId,
    kind: "run_import",
    key: input.idempotencyKey,
  } as const;
  const made = await runGuarded(db, [
    ...guarded(
      db,
      keyRow(db, { ...keyed, targetId: row.id, while: sql`1` }),
      "import-key",
    ),
    ...releasedActivity(db, input),
    insert,
  ]);
  if (made.ok) return undefined;
  const target = await keyedTarget(db, keyed);
  const answered = await answeredRow(db, imports, input.userId, target);
  return answered.id;
}

/**
 * The import a submission already started, when it carries a key we have
 * seen from this runner (`keyedRow`): refused when that import has gone
 * since, with the run it made (design 325).
 */
export async function repeatOf(
  db: PrimaryCoreDb,
  input: Readonly<Pick<StartImportInput, "userId" | "idempotencyKey">>,
): Promise<string | undefined> {
  if (input.idempotencyKey === undefined) return undefined;
  const made = await keyedRow(db, imports, {
    userId: input.userId,
    kind: "run_import",
    key: input.idempotencyKey,
  });
  return made?.id;
}

const DAY_S = 24 * 60 * 60;

/**
 * Count one of a runner's uploads today, and say whether it is within
 * `UPLOADS_PER_DAY`.
 */
export function isWithinUploadCap(
  db: CoreDb,
  userId: string,
  now = nowSeconds(),
): Promise<boolean> {
  return isWithinRateLimit(
    db,
    "upload-runner",
    userId,
    UPLOADS_PER_DAY,
    DAY_S,
    now,
  );
}

/**
 * A runner's upload, started, or refused with the sentence they read.
 */
export type FileUpload =
  | Readonly<{ isStarted: true; importId: string }>
  | Readonly<{ isStarted: false; refusal: string }>;

/**
 * A file a runner uploads: `startImport`, within `UPLOADS_PER_DAY` a
 * runner (SA-M29). A repeat of a submission returns its import and is not
 * counted again. A Garmin import calls `startImport` itself and is not
 * counted: each activity lands once, and only one that failed can be
 * fetched again (`releasedActivity`).
 *
 * The refusal is an answer, not an error: a thrown one reaches the form
 * as "We had a problem on our end", and this is the runner's to read.
 */
export async function startFileUpload(
  db: PrimaryCoreDb,
  importBucket: R2Bucket,
  queue: ImportsQueueProducer,
  input: Omit<StartImportInput, "garminActivityId">,
  report: ReportException,
): Promise<FileUpload> {
  const existing = await repeatOf(db, input);
  if (existing !== undefined) return { isStarted: true, importId: existing };
  if (!(await isWithinUploadCap(db, input.userId))) {
    return { isStarted: false, refusal: UPLOAD_REFUSALS.tooMany };
  }
  const { importId } = await startImport(
    db,
    importBucket,
    queue,
    input,
    report,
  );
  return { isStarted: true, importId };
}

/**
 * Where an import has got to, and the run at the end of it: together, so A1
 * has one poll. A duplicate's run is the one already logged. A run whose
 * weather cannot be read still comes, marked unread and reported once (#2519):
 * failing the poll had A1 say that a saved run was not.
 */
export interface ImportOutcome {
  status: ImportRow["status"];
  failureReason: string | null;
  run: RunSummary | undefined;
}

export async function getImportOutcome(
  db: CoreDb,
  userId: string,
  { importId, isUnreadTold }: ImportOutcomeInput,
  report: ReportException,
): Promise<ImportOutcome | undefined> {
  // The run comes with the import, in one read: joined on the runner too,
  // so an import can only ever carry its own runner's run.
  const [row] = await db
    // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; getImportOutcome reads one import with the run it made, scoped to its runner
    .select({ upload: imports, run: runs })
    .from(imports)
    .leftJoin(runs, and(eq(runs.id, imports.runId), eq(runs.userId, userId)))
    .where(and(eq(imports.id, importId), eq(imports.userId, userId)))
    .limit(1);
  if (row === undefined) return undefined;
  return {
    status: row.upload.status,
    failureReason: row.upload.failureReason,
    run:
      row.run === null
        ? undefined
        : await summaryOfRun(db, userId, row.run, (error) => {
            if (isUnreadTold === true) return;
            report(error, { importId, surface: "upload-card-conditions" });
          }),
  };
}
