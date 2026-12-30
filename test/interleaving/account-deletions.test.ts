/**
 * Every writer of `account_deletions`, run in every gap of every other
 * (#1595, design 502). `WRITERS` is the registry: a write to the table
 * from a function with no row here fails, and each row is tried against
 * each other and against a second copy of itself.
 */
import { eq, isNull } from "drizzle-orm";
import { vi } from "vitest";

import { session, user } from "../../src/db/schema-auth";
import {
  accountDeletions,
  emailVerifications,
  idempotencyKeys,
  moderationActions,
  userProfiles,
} from "../../src/db/schema-core";
import { nowSeconds } from "../../src/lib/now";
import { keepAccount } from "../../src/modules/account/data/deletion";
import {
  confirmDeletionLink,
  reopenDeletionWrites,
  reopenHeldBy,
  sendDeletionLink,
} from "../../src/modules/account/data/deletion-link";
import { outboxInsertWhere, oweOutbox } from "../../src/modules/ops/outbox";
import {
  reopenEmailFor,
  unbanUser,
} from "../../src/modules/safety/runners/bans";
import { fakeMail } from "../email/helpers";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  closeAccount,
  db,
  effects,
  emailsToSend,
  gatesOf,
  NOW,
  onlyRunner,
  purge,
  request,
  signIn,
} from "./world";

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
 * The registry. A press that needs something its start does not show (a
 * Keep with no deletion on the page) sends a value nothing matches, as a
 * page left open would.
 */
const WRITERS: readonly RegisteredWriter<World>[] = [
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

async function seed(start: Start): Promise<World> {
  const runner = await onlyRunner();
  const { userId } = runner;
  let { sessionId } = runner;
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

describeWriters("accountDeletions", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf,
  rows: () => db.select().from(accountDeletions),
});
