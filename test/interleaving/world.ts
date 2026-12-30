import { eq } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { vi } from "vitest";

import { account, session, user } from "../../src/db/schema-auth";
import {
  accountDeletions,
  emailVerifications,
  gaveUp,
  idempotencyKeys,
  moderationActions,
  notifications,
  outbox,
  rateLimits,
  stravaConnections,
  stravaRevocations,
  userProfiles,
} from "../../src/db/schema-core";
import { env, primaryCoreDb } from "../../src/env";
import { DELETION_GRACE_S } from "../../src/lib/contracts";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import { readOutboxRow } from "../../src/lib/sql/outbox";
import { requestAccountDeletion } from "../../src/modules/account/data/deletion";
import { ageClosure } from "../../src/modules/account/data/deletion-link";
import {
  PURGE_BUDGET_MS,
  purgeDueAccounts,
} from "../../src/modules/account/purge/purge";
import { auth } from "../../src/modules/auth/instance";
import { gatesFor } from "../../src/modules/auth/request-gates";
import { isStillTrue } from "../../src/modules/ops/owed-email/still-true";
import { outboxInsert, oweOutbox } from "../../src/modules/ops/outbox";
import { forgetMaker } from "../../src/modules/products/service";
import { disconnectStrava } from "../../src/modules/runs";
import { banEmail, banUser } from "../../src/modules/safety/runners/bans";
import { seedUser } from "../email/helpers";
import { noPurge } from "../purge-spy";

/**
 * What the interleaving registries share: one runner and their session,
 * the app's gates over it, the presses and the purge that write several of
 * the tables, and the text of what is left.
 */
export const NOW = 1_800_000_000;
/**
When a start's rows were made, before the page or message was read.
*/
export const EARLIER = NOW - 3600;

export const db = primaryCoreDb();

function revokeStrava(userId: string): Promise<void> {
  return disconnectStrava(db, undefined, userId, rethrow);
}

/**
Nothing here waits on the email's fast path: what is owed is in the outbox.
*/
function ignore(): void {
  // Left in the outbox.
}

export function rethrow(error: unknown): never {
  throw error;
}

export const effects = {
  keepAlive: ignore,
  report: rethrow,
  settle: () => Promise.resolve(),
  disconnectStrava: revokeStrava,
  purgeFor: () => noPurge,
};

/**
 * The app's own gates, over the session row the runner's browser names: a
 * runner's press asks the one its server function asks.
 */
export function gatesOf(sessionId: string) {
  return gatesFor(() => new Headers(), {
    auth,
    session: async () => {
      const [row] = await db
        .select()
        .from(session)
        .where(eq(session.id, sessionId));
      return row === undefined
        ? auth.api.getSession({ headers: new Headers() })
        : { user: { id: row.userId }, session: row };
    },
  });
}

export async function request(sessionId: string): Promise<unknown> {
  return requestAccountDeletion(
    db,
    {
      ...(await gatesOf(sessionId).requireSignedInSince()),
      currentPassword: "hunter22",
      checkPassword: () => Promise.resolve({ status: "own" }),
      idempotencyKey: newUlid(),
    },
    effects,
    nowSeconds(),
  );
}

export async function closeAccount(userId: string, isForAge: boolean) {
  const bannedAt = nowSeconds();
  const ban = {
    userId,
    reason: "Closed",
    rule: isForAge ? ("under_18" as const) : ("spam" as const),
    bannedBy: "operator",
    seenAt: bannedAt,
  };
  // As `banUserAction` composes it, which no test can import (R-41).
  const age = await ageClosure(db, userId, isForAge, bannedAt);
  const debt = oweOutbox(age.email ?? banEmail(ban, bannedAt));
  await banUser(
    ban,
    noPurge,
    (database) => [...age.writes(database), outboxInsert(database, debt)],
    undefined,
    bannedAt,
  );
}

/**
 * The daily purge, on the first firing after a week from now: every
 * deletion a press here schedules is due.
 */
export async function purge(): Promise<void> {
  await purgeDueAccounts(
    [],
    {
      core: db,
      forgetBands: () => Promise.resolve(),
      revokeStrava,
      importsBucket: env.IMPORTS,
      report: rethrow,
      now: NOW + DELETION_GRACE_S + 1,
      forgetMaker,
      purgePages: noPurge,
    },
    firstRoundOnly(),
  );
}

/**
 * A clock that spends the firing's budget by its second reading, so the
 * purge claims once: a second claim in the same firing is its next run.
 */
function firstRoundOnly(): () => number {
  let reading = 0;
  return () => {
    reading += PURGE_BUDGET_MS;
    return reading;
  };
}

export async function signIn(userId: string): Promise<string> {
  const id = newUlid();
  const at = new Date();
  await db.insert(session).values({
    id,
    userId,
    token: newUlid(),
    expiresAt: new Date((NOW + 86_400) * 1000),
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

/**
 * What the owed emails that would be sent now say. The rest are dropped at
 * the send, so an owed row that is no longer true is nothing left behind.
 */
export async function emailsToSend(): Promise<unknown[]> {
  const owed = await db.select().from(outbox).orderBy(outbox.dedupeKey);
  const sent: unknown[] = [];
  for (const { kind, payload } of owed) {
    const row = readOutboxRow(kind, payload);
    if (!row.ok || row.message.kind !== "email") {
      throw new Error(`owed a ${kind}, not an email`);
    }
    if (await isStillTrue(db, row.message.payload, nowSeconds())) {
      sent.push(row.message.payload.email.template);
    }
  }
  return sent;
}

/**
 * A runner with a password, a profile and a session, and no other row, in
 * a database emptied of what the last run left: `also` first, then the
 * tables every start shares. The clock is left at `EARLIER`, for the
 * start's own rows.
 */
export async function onlyRunner(
  also: readonly SQLiteTable[] = [],
): Promise<{ readonly userId: string; readonly sessionId: string }> {
  const [first, ...rest] = [
    ...also,
    accountDeletions,
    emailVerifications,
    moderationActions,
    notifications,
    outbox,
    gaveUp,
    idempotencyKeys,
    rateLimits,
    stravaConnections,
    stravaRevocations,
    userProfiles,
    session,
    account,
    user,
  ].map((table) => db.delete(table));
  if (first !== undefined) await db.batch([first, ...rest]);
  vi.setSystemTime(EARLIER * 1000);
  const { userId } = await seedUser({ email: "runner@example.test" });
  const at = new Date();
  await db.batch([
    db.insert(userProfiles).values({ userId, username: "runner_one" }),
    db.insert(account).values({
      id: newUlid(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: "hash",
      createdAt: at,
      updatedAt: at,
    }),
  ]);
  return { userId, sessionId: await signIn(userId) };
}

/**
A minted id, as `newUlid` makes them, or an invite code.
*/
const MINTED = /\b(?:[0-9A-HJKMNP-TV-Z]{26}|DIAL-[0-9A-Z]{4}-[0-9A-Z]{4})\b/gu;

/**
 * `text` with `names` in place of the ids a start made, and one word for
 * each id or code minted since, which no two runs share.
 */
export function named(
  text: string,
  names: Readonly<Record<string, string>>,
): string {
  let said = text;
  for (const [name, id] of Object.entries(names)) {
    said = said.replaceAll(id, () => name);
  }
  return said.replaceAll(MINTED, "minted");
}

/**
Every row of `tables` as text, its ids `named`.
*/
export async function leftIn(
  tables: readonly SQLiteTable[],
  names: Readonly<Record<string, string>>,
): Promise<string> {
  const written: string[] = [];
  for (const table of tables) {
    const found = await db.select().from(table);
    const rows = found.map((row) => named(JSON.stringify(row), names));
    // Sorted: the order rows come back in is not a result.
    written.push(rows.toSorted((a, b) => a.localeCompare(b)).join("\n"));
  }
  return written.join("\n--\n");
}
