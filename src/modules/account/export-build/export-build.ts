/**
 * The export's queued build: the runner's rows and files, streamed into one
 * ZIP in `IMPORTS`, then the email.
 *
 * **Server-only**: it imports the zip library, which must never reach the
 * client bundle, so no route may import it. The dispatch runs it.
 *
 * **Streaming, one file in memory at a time.** `makeZip` pulls the next
 * file from `entries()` only once the last is written, and each is fetched
 * from R2 only when asked. R2 takes a stream only of known length, so the
 * length is computed first (`predictLength`) from the sizes the bucket
 * listings report, and piped through a `FixedLengthStream` of that length.
 */
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import { makeZip, predictLength } from "client-zip";

import {
  accountDeletions,
  dataExports,
  runs,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb, env, type PrimaryCoreDb, primaryCoreDb } from "../../../env";
import { EXPORT_LINK_TTL_S } from "../../../lib/contracts/data-export";
import { entryPhotoPrefix } from "../../../lib/entry-photo-key";
import { garmentPhotoPrefix } from "../../../lib/garment-photo-key";
import { newUlid } from "../../../lib/ids";
import { importFilePrefix } from "../../../lib/import-file-key";
import { nowSeconds } from "../../../lib/now";
import { listedPages } from "../../../lib/sql/r2-pages";
import { emailDebt } from "../../email";
import {
  type OutboxDebtOf,
  outboxInsertWhere,
  oweOutbox,
} from "../../ops/outbox";
import { captureException } from "../../ops/sentry";
import { settleOwedEmail } from "../../ops/owed-email";
import { exportKeyFor, failExport, IN_FLIGHT } from "../data";
import { exportData } from "./export";
import {
  exportFiles,
  type ExportObject,
  type ExportText,
} from "./export-files";
import { exportConsumers, type ExportConsumers } from "../data";
import { Uncounted } from "../../ops/limits";

type Db = ReturnType<typeof drizzle>;
type Report = (error: unknown, context: Record<string, string>) => void;

export interface BuildDeps {
  readonly db: PrimaryCoreDb;
  readonly media: Pick<R2Bucket, "get" | "list">;
  readonly imports: Pick<R2Bucket, "get" | "list" | "put" | "delete">;
  readonly report: Report;
  /**
  The email's fast path (ops' `settleOwedEmail`); the drain is its net.
  */
  readonly settle: (
    db: PrimaryCoreDb,
    debt: OutboxDebtOf<"email">,
  ) => Promise<void>;
  readonly now: number;
  /**
  The largest export this builds; `EXPORT_CAPS` unless a test hands smaller.
  */
  readonly caps?: ExportCaps;
}

export interface ExportCaps {
  readonly runs: number;
  readonly garments: number;
  readonly bytes: number;
}

/**
 * The largest export a build makes: past any of these, the export is
 * marked `too-large` and the daily digest names it, to be made by hand.
 * Numbers the owner may retune.
 */
export const EXPORT_CAPS: ExportCaps = {
  runs: 5000,
  garments: 5000,
  bytes: 4 * 1024 * 1024 * 1024,
};

/**
 * R2, not D1: which rows name which of these objects is decided in code
 * (`exportFiles`).
 */
async function sizesUnder(
  bucket: Pick<R2Bucket, "list">,
  prefixes: readonly string[],
): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  for (const prefix of prefixes) {
    for await (const objects of listedPages(bucket, prefix)) {
      for (const object of objects) sizes.set(object.key, object.size);
    }
  }
  return sizes;
}

type StoredSizes = Record<"media" | "imports", Map<string, number>>;

async function storedSizesOf(
  deps: BuildDeps,
  userId: string,
): Promise<StoredSizes> {
  return {
    media: await sizesUnder(deps.media, [
      entryPhotoPrefix(userId),
      garmentPhotoPrefix(userId),
    ]),
    imports: await sizesUnder(deps.imports, [importFilePrefix(userId)]),
  };
}

function totalOf(rows: readonly { readonly n: number }[]): number {
  return rows.reduce((total, row) => total + row.n, 0);
}

async function isPastCaps(
  db: Db,
  userId: string,
  stored: StoredSizes,
  caps: ExportCaps,
): Promise<boolean> {
  const [runCounts, garmentCounts] = await db.batch([
    db.select({ n: count() }).from(runs).where(eq(runs.userId, userId)),
    db
      .select({ n: count() })
      .from(wardrobeItems)
      .where(eq(wardrobeItems.userId, userId)),
  ]);
  let bytes = 0;
  for (const size of [...stored.media.values(), ...stored.imports.values()]) {
    bytes += size;
  }
  return (
    totalOf(runCounts) > caps.runs ||
    totalOf(garmentCounts) > caps.garments ||
    bytes > caps.bytes
  );
}

const ZERO_CHUNK = 64 * 1024;

/**
 * `size` zero bytes, a chunk at a time: the stand-in for a file that went
 * missing, so the ZIP still ends at the length R2 was promised.
 */
function zeros(size: number): ReadableStream<Uint8Array> {
  let left = size;
  return new ReadableStream({
    pull(controller) {
      if (left > 0) {
        const chunk = Math.min(left, ZERO_CHUNK);
        left -= chunk;
        controller.enqueue(new Uint8Array(chunk));
      } else {
        controller.close();
      }
    },
  });
}

/**
 * The ZIP, written to `key`: the texts first, then each object fetched as
 * the zip asks for it.
 *
 * **A file gone since the listing never errors the stream.** An errored
 * body leaves R2's `put` with rejections nobody holds ("Network connection
 * lost", measured in workerd), and throwing inside the zip library does
 * the same. So a missing file is written as zeros of its listed size, the
 * upload completes at its promised length, and then the half-made ZIP is
 * deleted and this throws; the queue's retry lists again (law 3).
 */
async function writeZip(
  deps: BuildDeps,
  key: string,
  files: { texts: readonly ExportText[]; objects: readonly ExportObject[] },
): Promise<void> {
  const made = new Date(deps.now * 1000);
  const encoder = new TextEncoder();
  const texts = files.texts.map((text) => ({
    name: text.name,
    input: encoder.encode(text.text),
    lastModified: made,
  }));
  const length = predictLength([
    ...texts.map((text) => ({ name: text.name, size: text.input.byteLength })),
    ...files.objects.map((object) => ({
      name: object.name,
      size: object.size,
    })),
  ]);
  const buckets = { media: deps.media, imports: deps.imports };
  const missing: string[] = [];
  async function* entries() {
    yield* texts;
    for (const object of files.objects) {
      const stored = await buckets[object.bucket].get(object.key);
      if (stored === null) missing.push(object.key);
      yield {
        name: object.name,
        input: stored === null ? zeros(object.size) : stored.body,
        size: object.size,
        lastModified: stored?.uploaded,
      };
    }
  }
  const { readable, writable } = new FixedLengthStream(length);
  await Promise.all([
    deps.imports.put(key, readable, {
      httpMetadata: { contentType: "application/zip" },
    }),
    makeZip(entries()).pipeTo(writable),
  ]);
  if (missing.length === 0) {
    return;
  }

  await deps.imports.delete(key);
  throw new Error("an export file went missing");
}

/**
 * The `account_export` job: claim the row, build and stage the ZIP, then
 * mark it ready and owe the email in one batch. A finished, failed or
 * missing row claims nothing.
 *
 * **Every claim is its own** (`claim_id`). `building` is claimable again, so
 * a redelivery after a crash rebuilds rather than stranding the row; it also
 * means a duplicate can take the claim while another build still runs. So
 * each build writes its own ZIP (the key carries the claim), the ready
 * update and the email are both held to the claim, and a build that finds
 * its claim taken deletes its ZIP: one export sends one email. A build that
 * dies after its `put` can leave a ZIP no row names, which the bucket's
 * lifecycle rule on `exports/` removes (D-85).
 *
 * An export past `EXPORT_CAPS` is marked `too-large` before its rows are
 * read, with no retry and no report.
 */
export async function buildExport(
  deps: BuildDeps,
  exportId: string,
): Promise<void> {
  const { db, now } = deps;
  const claimId = newUlid();
  // separate-writes -- a stop between leaves the row `building` under this
  // claim: a redelivery or the sweep, past the lease, claims it afresh and
  // builds again
  const [row] = await db
    .update(dataExports)
    .set({ status: "building", claimedAt: now, claimId })
    .where(
      and(eq(dataExports.id, exportId), inArray(dataExports.status, IN_FLIGHT)),
    )
    .returning({
      userId: dataExports.userId,
      linkToken: dataExports.linkToken,
    });
  if (row === undefined) return;
  const { userId } = row;
  const key = exportKeyFor({ userId, id: exportId, claimId });
  const mine = (status: "building" | "ready") =>
    sql.join(
      [
        eq(dataExports.id, exportId),
        eq(dataExports.claimId, claimId),
        eq(dataExports.status, status),
      ],
      sql` and `,
    );
  try {
    const stored = await storedSizesOf(deps, userId);
    if (await isPastCaps(db, userId, stored, deps.caps ?? EXPORT_CAPS)) {
      // Final, and acked: the digest names it for a copy made by hand.
      await db
        .update(dataExports)
        .set({ status: "too-large" })
        .where(mine("building"));
      return;
    }
    const data = await exportData(db, userId);
    await writeZip(deps, key, exportFiles(data, stored, now));
  } catch (error) {
    // The ids, never a file name or a byte (law 7); the queue retries.
    deps.report(error, { surface: "account-export-build", exportId, userId });
    throw error;
  }
  // Owed in the batch that readies this build's own claim, which lands
  // once.
  const debt = oweOutbox(
    emailDebt(
      new Uncounted("claimed"),
      {
        to: { userId },
        template: { kind: "export_ready", token: row.linkToken },
      },
      { dedupeKey: `export_ready:${exportId}` },
    ),
  );
  // An account whose purge has started is readied nothing, so this build
  // removes its own ZIP below.
  const purging = sql`select 1 from ${accountDeletions} where ${accountDeletions.userId} = ${userId} and ${accountDeletions.purgeStartedAt} is not null`;
  const [readied] = await db.batch([
    // batch-unguarded -- a build whose claim was taken over readies nothing:
    // the email after it is held to this claim's own row (`mine("ready")`), and
    // the answer read back removes what this build wrote
    db
      .update(dataExports)
      .set({
        status: "ready",
        readyAt: now,
        expiresAt: now + EXPORT_LINK_TTL_S,
      })
      .where(sql`${mine("building")} and not exists (${purging})`)
      .returning({ id: dataExports.id }),
    outboxInsertWhere(
      db,
      debt,
      { table: dataExports, where: mine("ready") },
      now,
    ),
  ]);
  if (readied.length === 0) {
    // The claim was taken over, the row failed or went while this built, or
    // the account's purge began: another build owns the export now, or
    // nobody does. Nothing was owed; what this build wrote is its own to
    // remove.
    await deps.imports.delete(key);
    return;
  }
  await deps.settle(db, debt);
}

function liveBuildDeps(): BuildDeps {
  return {
    db: primaryCoreDb(),
    media: env.MEDIA,
    imports: env.IMPORTS,
    report: captureException,
    settle: (db, debt) => settleOwedEmail(db, debt),
    now: nowSeconds(),
  };
}

export function exportConsumersFromEnv(): ExportConsumers {
  return exportConsumers(
    {
      build: (exportId) => buildExport(liveBuildDeps(), exportId),
      fail: (exportId) => failExport(coreDb(), exportId, captureException),
    },
    captureException,
  );
}
