/**
 * Every writer of `account_deletions`, run in every gap of every other
 * (#1595, design 502). `WRITERS` is the registry: a write to the table
 * from a function with no row here fails, and each row is tried against
 * each other and against a second copy of itself.
 */
import { eq, isNull } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { account, session, user } from "../../src/db/schema-auth";
import {
  accountDeletions,
  emailVerifications,
  idempotencyKeys,
  moderationActions,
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
import {
  keepAccount,
  requestAccountDeletion,
} from "../../src/modules/account/data/deletion";
import {
  ageClosure,
  confirmDeletionLink,
  reopenDeletionWrites,
  reopenHeldBy,
  sendDeletionLink,
} from "../../src/modules/account/data/deletion-link";
import {
  PURGE_BUDGET_MS,
  purgeDueAccounts,
} from "../../src/modules/account/purge/purge";
import { auth } from "../../src/modules/auth/instance";
import { gatesFor } from "../../src/modules/auth/request-gates";
import { isStillTrue } from "../../src/modules/ops/owed-email/still-true";
import {
  outboxInsert,
  outboxInsertWhere,
  oweOutbox,
} from "../../src/modules/ops/outbox";
import { forgetMaker } from "../../src/modules/products/service";
import { disconnectStrava } from "../../src/modules/runs";
import {
  banEmail,
  banUser,
  reopenEmailFor,
  unbanUser,
} from "../../src/modules/safety/runners/bans";
import { fakeMail, seedUser } from "../email/helpers";
import { noPurge } from "../purge-spy";
import { didLand, interleave, type Bench, type Writer } from "./interleave";

const NOW = 1_800_000_000;
const db = primaryCoreDb();

/**
What a press was shown, and the ids its request carries.
*/
interface World {
  readonly userId: string;
  /**
  The session the runner's browser holds, whether or not it still stands.
  */
  readonly sessionId: string;
  readonly seenBannedAt: number | undefined;
  readonly seenPurgeAfter: number | undefined;
  readonly token: string | undefined;
}

type Start = "open" | "asked" | "closed, with a link" | "closed for age";

function revokeStrava(userId: string): Promise<void> {
  return disconnectStrava(db, undefined, userId, rethrow);
}

/**
Nothing here waits on the email's fast path: what is owed is in the outbox.
*/
function ignore(): void {
  // Left in the outbox.
}

function rethrow(error: unknown): never {
  throw error;
}

const effects = {
  keepAlive: ignore,
  report: rethrow,
  settle: () => Promise.resolve(),
  disconnectStrava: revokeStrava,
  purgeFor: () => noPurge,
};

/**
 * The app's own gates, over the session row the runner's browser names, as
 * `requestDeletionFn` and `keepAccountFn` ask them.
 */
function gatesOf(sessionId: string) {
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

async function request(sessionId: string): Promise<unknown> {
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

async function closeAccount(userId: string, isForAge: boolean) {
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

async function reopen(userId: string, seenBannedAt: number): Promise<void> {
  // As `unbanUserAction` composes it.
  const debt = oweOutbox(await reopenEmailFor(userId));
  await unbanUser(userId, "operator", {
    seenBannedAt,
    reopening: {
      owe: (database, stillBanned) =>
        outboxInsertWhere(database, debt, stillBanned),
      settle: () => Promise.resolve(),
    },
    deletion: {
      heldBy: reopenHeldBy(userId),
      writes: (database, stillBanned) =>
        reopenDeletionWrites(database, userId, stillBanned),
    },
  });
}

/**
 * The daily purge, on the first firing after a week from now: every
 * deletion a press here schedules is due.
 */
async function purge(): Promise<void> {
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

interface Row extends Writer<World> {
  /**
  Where its writes to the table are: the file, and the function.
  */
  readonly sites: readonly `${string} ${string}`[];
}

/**
 * The registry. A press that needs something its start does not show (a
 * Keep with no deletion on the page) sends a value nothing matches, as a
 * page left open would.
 */
const WRITERS: readonly Row[] = [
  {
    name: "the runner asks for deletion",
    sites: ["account/data/deletion.ts requestAccountDeletion"],
    prepare: ({ sessionId }) => Promise.resolve(() => request(sessionId)),
  },
  {
    name: "the runner keeps the account",
    sites: ["account/data/deletion.ts keepAccount"],
    prepare: ({ sessionId, seenPurgeAfter = 0 }) =>
      Promise.resolve(async () =>
        keepAccount(
          db,
          await gatesOf(sessionId).requireUserIdWhileLeaving(),
          seenPurgeAfter,
        ),
      ),
  },
  {
    name: "a closed runner confirms the deletion link",
    sites: ["account/data/deletion-link.ts deletionWhileClosed"],
    prepare: ({ token }) =>
      Promise.resolve(() => confirmDeletionLink(db, token, effects)),
  },
  {
    name: "the Desk closes the account for age",
    sites: ["account/data/deletion-link.ts ageClosure"],
    prepare: ({ userId }) => Promise.resolve(() => closeAccount(userId, true)),
  },
  {
    name: "the Desk reopens the account",
    sites: ["account/data/deletion-link.ts reopenDeletionWrites"],
    prepare: ({ userId, seenBannedAt = 0 }) =>
      Promise.resolve(() => reopen(userId, seenBannedAt)),
  },
  {
    name: "the purge",
    sites: [
      "account/purge/purge.ts claimDue",
      "account/purge/purge.ts deleteAccountRows",
    ],
    prepare: () => Promise.resolve(purge),
  },
];

const STARTS: readonly Start[] = [
  "open",
  "asked",
  "closed, with a link",
  "closed for age",
];

function tokenIn(html = ""): string | undefined {
  const href = /href="([^"]+)"/u.exec(html)?.[1] ?? "";
  return (
    new URL(href.replaceAll("&amp;", "&")).searchParams.get("token") ??
    undefined
  );
}

async function signIn(userId: string): Promise<string> {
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

async function seed(start: Start): Promise<World> {
  await db.batch([
    db.delete(accountDeletions),
    db.delete(emailVerifications),
    db.delete(outbox),
    db.delete(moderationActions),
    db.delete(idempotencyKeys),
    db.delete(rateLimits),
    db.delete(stravaConnections),
    db.delete(stravaRevocations),
    db.delete(userProfiles),
    db.delete(session),
    db.delete(account),
    db.delete(user),
  ]);
  vi.setSystemTime((NOW - 3600) * 1000);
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
  let sessionId = await signIn(userId);
  let token: string | undefined;
  switch (start) {
    case "asked": {
      // Which signs them out, so to keep the account they sign in again.
      await request(sessionId);
      sessionId = await signIn(userId);
      break;
    }
    case "closed for age": {
      await closeAccount(userId, true);
      break;
    }
    case "closed, with a link": {
      await closeAccount(userId, false);
      const mail = fakeMail();
      const seenBannedAt = nowSeconds();
      await sendDeletionLink(db, { userId, seenBannedAt }, mail, seenBannedAt);
      token = tokenIn(mail.sent[0]?.html);

      break;
    }
    default: {
      break;
    }
  }
  const [profile] = await db
    .select({ bannedAt: userProfiles.bannedAt })
    .from(userProfiles);
  const [deletion] = await db
    .select({ purgeAfter: accountDeletions.purgeAfter })
    .from(accountDeletions);
  vi.setSystemTime(NOW * 1000);
  return {
    userId,
    sessionId,
    token,
    seenBannedAt: profile?.bannedAt ?? undefined,
    seenPurgeAfter: deletion?.purgeAfter,
  };
}

/**
 * What the owed emails that would be sent now say. The rest are dropped at
 * the send, so an owed row that is no longer true is nothing left behind.
 */
async function emailsToSend(): Promise<unknown[]> {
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
 * What the writers leave, in the tables any of them writes. The runner's
 * id is new in each run, so it is named; minted ids are left out. A
 * press's key is its own receipt, so it counts only when it outlives the
 * account.
 */
async function stateOf({ userId }: World): Promise<string> {
  const owed = await emailsToSend();
  const [users, profiles, deletions, sessions, links, actions, orphans] =
    await db.batch([
      db.select({ id: user.id }).from(user),
      db
        .select({ at: userProfiles.bannedAt, why: userProfiles.banReason })
        .from(userProfiles),
      db.select().from(accountDeletions),
      db.select({ of: session.userId }).from(session),
      db
        .select({
          purpose: emailVerifications.purpose,
          usedAt: emailVerifications.usedAt,
        })
        .from(emailVerifications),
      db
        .select({ action: moderationActions.action })
        .from(moderationActions)
        .orderBy(moderationActions.action),
      db
        .select({ target: idempotencyKeys.targetId })
        .from(idempotencyKeys)
        .leftJoin(user, eq(user.id, idempotencyKeys.userId))
        .where(isNull(user.id)),
    ]);
  return JSON.stringify(
    { users, profiles, deletions, sessions, links, owed, actions, orphans },
    undefined,
    1,
  ).replaceAll(userId, "RUNNER");
}

function benchFrom(start: Start): Bench<World> {
  return { reset: () => seed(start), stateOf };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const TRIED = STARTS.flatMap((start) =>
  WRITERS.flatMap((first) =>
    WRITERS.map((second) => ({
      name: `${start}: ${first.name}, while ${second.name}`,
      start,
      first,
      second,
    })),
  ),
);

describe("account_deletions, one writer in another's gap", () => {
  it.each(TRIED)("$name", async ({ start, first, second }) => {
    const { misses } = await interleave(benchFrom(start), first, second);
    expect(misses).toEqual([]);
  });

  it.each(WRITERS)(
    "$name changes the table from some start",
    async (writer) => {
      let didChange = false;
      for (const start of STARTS) {
        const world = await seed(start);
        const before = await db.select().from(accountDeletions);
        const press = await writer.prepare(world);
        await didLand(press);
        const after = await db.select().from(accountDeletions);
        didChange ||= JSON.stringify(before) !== JSON.stringify(after);
      }
      expect(didChange).toBe(true);
    },
  );
});

const SOURCES: Record<string, string> = import.meta.glob(
  "../../src/modules/**/*.ts",
  { query: "?raw", import: "default", eager: true },
);

/**
 * A write to the table: the builder's three verbs, the held delete, and
 * the purge's list of tables and their owner's column.
 */
const WRITE =
  /(?:\.(?:insert|update|delete)\(|heldDelete\(\w+,|\[)\s*accountDeletions\s*[,)]/gu;

it("every function that writes account_deletions has a row", () => {
  const found = Object.entries(SOURCES).flatMap(([file, source]) =>
    Array.from(source.matchAll(WRITE), ({ index }) => {
      const declared = source
        .slice(0, index)
        .matchAll(/^(?:export )?(?:async )?function (\w+)/gmu);
      const name = [...declared].at(-1)?.[1];
      return `${file.replace("../../src/modules/", "")} ${name ?? "?"}`;
    }),
  );
  const rows = WRITERS.flatMap(({ sites }) => sites);
  expect(new Set(found)).toEqual(new Set<string>(rows));
});
