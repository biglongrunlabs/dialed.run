/**
 * Every writer of `data_exports`, run in every gap of every other (#1595,
 * design 502).
 */
import { getTableColumns } from "drizzle-orm";
import { vi } from "vitest";

import { user } from "../../src/db/schema-auth";
import { dataExports } from "../../src/db/schema-core";
import { env } from "../../src/env";
import { EXPORT_LINK_TTL_S } from "../../src/lib/contracts/data-export";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import {
  exportKeyFor,
  failExport,
  requestExport,
} from "../../src/modules/account/data/data-exports";
import { buildExport } from "../../src/modules/account/export-build/export-build";
import { sweepExports } from "../../src/modules/account/export-build/export-sweep";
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
  purge,
  request,
  rethrow,
} from "./world";

const LINK_TOKEN = "a".repeat(32);

const BUILD = "a build";
const PURGE = "the purge";
const SWEEP = "account/export-build/export-sweep.ts";

interface World {
  readonly userId: string;
  readonly sessionId: string;
  readonly exportId: string;
}

/**
Nothing here runs the job: a build is a writer of its own.
*/
const queue = { send: () => Promise.resolve() };

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the runner asks for an export",
    sites: ["account/data/data-exports.ts requestExport"],
    prepare: ({ sessionId }) => {
      const idempotencyKey = newUlid();
      return Promise.resolve(async () =>
        requestExport(
          db,
          {
            userId: await gatesOf(sessionId).requireUserIdBeforeTerms(),
            idempotencyKey,
          },
          { queue, report: rethrow },
          nowSeconds(),
        ),
      );
    },
  },
  {
    name: BUILD,
    sites: ["account/export-build/export-build.ts buildExport"],
    prepare: ({ exportId }) =>
      Promise.resolve(() =>
        buildExport(
          {
            db,
            media: env.MEDIA,
            imports: env.IMPORTS,
            report: rethrow,
            settle: () => Promise.resolve(),
            now: nowSeconds(),
          },
          exportId,
        ),
      ),
  },
  {
    name: "a build's message is given up on",
    sites: ["account/data/data-exports.ts failExport"],
    prepare: ({ exportId }) =>
      Promise.resolve(() =>
        failExport(db, exportId, () => {
          // Every dead letter is reported.
        }),
      ),
  },
  {
    name: "the hourly sweep",
    sites: [`${SWEEP} forgetFailures`, `${SWEEP} expireExports`],
    prepare: () =>
      Promise.resolve(() =>
        sweepExports([], {
          db,
          bucket: env.IMPORTS,
          queue,
          report: rethrow,
          now: nowSeconds(),
        }),
      ),
  },
  {
    name: PURGE,
    sites: ["account/purge/purge.ts deleteAccountRows"],
    prepare: () => Promise.resolve(purge),
  },
];

type Start =
  "none yet" | "asked for" | "asked for, and leaving" | "failed" | "expired";

const STARTS: readonly Start[] = [
  "none yet",
  "asked for",
  "asked for, and leaving",
  "failed",
  "expired",
];

/**
 * The exports, without their claim: which build last held a row that has
 * ended is no difference between two orders. The ZIP it left is, and that
 * is read from the bucket.
 */
async function exportsLeft(): Promise<unknown[]> {
  const { id, userId, status, linkToken, requestedAt, readyAt, expiresAt } =
    getTableColumns(dataExports);
  return db
    .select({ id, userId, status, linkToken, requestedAt, readyAt, expiresAt })
    .from(dataExports)
    .orderBy(requestedAt);
}

async function storedZips(): Promise<string[]> {
  const { objects } = await env.IMPORTS.list({ prefix: "exports/" });
  return objects.map(({ key }) => key);
}

/**
An export that ended: given up on, or ready with its link run out. Both
leave their ZIP.
*/
async function overExport(
  userId: string,
  id: string,
  outcome: Readonly<{ status: "failed" | "ready"; expiresAt?: number }>,
): Promise<void> {
  const claimId = newUlid();
  await db.insert(dataExports).values({
    id,
    userId,
    idempotencyKey: newUlid(),
    linkToken: LINK_TOKEN,
    requestedAt: EARLIER - EXPORT_LINK_TTL_S,
    claimId,
    ...outcome,
  });
  await env.IMPORTS.put(exportKeyFor({ userId, id, claimId }), "zip");
}

async function askedFor(userId: string, id: string): Promise<void> {
  await db.insert(dataExports).values({
    id,
    userId,
    idempotencyKey: newUlid(),
    linkToken: LINK_TOKEN,
    requestedAt: EARLIER,
    status: "pending",
  });
}

const SEEDS: Readonly<Record<Start, (world: World) => Promise<unknown>>> = {
  "none yet": () => Promise.resolve(),
  "asked for": ({ userId, exportId }) => askedFor(userId, exportId),
  "asked for, and leaving": async ({ userId, exportId, sessionId }) => {
    await askedFor(userId, exportId);
    await request(sessionId);
  },
  failed: ({ userId, exportId }) =>
    overExport(userId, exportId, { status: "failed" }),
  expired: ({ userId, exportId }) =>
    overExport(userId, exportId, { status: "ready", expiresAt: EARLIER }),
};

async function seed(start: Start): Promise<World> {
  const zips = await storedZips();
  for (const key of zips) await env.IMPORTS.delete(key);
  const { userId, sessionId } = await onlyRunner([dataExports]);
  const world = { userId, sessionId, exportId: newUlid() };
  await SEEDS[start](world);
  vi.setSystemTime(NOW * 1000);
  return world;
}

describeWriters("dataExports", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ userId, exportId }) => {
    const names = { RUNNER: userId, EXPORT: exportId };
    return [
      named(JSON.stringify([await exportsLeft(), await storedZips()]), names),
      await leftIn([user], names),
      JSON.stringify(await emailsToSend()),
    ]
      .join("\n--\n")
      .replaceAll(/[0-9a-f]{32}/gu, "token");
  },
  rows: () => db.select().from(dataExports),
  // A runner who is leaving can't ask for an export, so at the purge, a week
  // on, theirs has long been built or given up on. Were a build to end
  // after the purge emptied the bucket, the bucket's own rule deletes its ZIP
  // within 8 days (D-85).
  apart: [[BUILD, PURGE]],
});
