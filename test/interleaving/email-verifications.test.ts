/**
 * Every function that writes `email_verifications`, run in every gap of
 * every other (#1595, design 502): the links that confirm an address, move
 * the account to a new one, or let a closed account be deleted.
 */
import { eq } from "drizzle-orm";
import { vi } from "vitest";

import { session, user } from "../../src/db/schema-auth";
import {
  accountDeletions,
  emailVerifications,
  outbox,
  userProfiles,
} from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import {
  confirmDeletionLink,
  reopenDeletionWrites,
  reopenHeldBy,
  sendDeletionLink,
} from "../../src/modules/account/data/deletion-link";
import { readEmailLink } from "../../src/modules/account/verification/email-links";
import {
  confirmEmail,
  requestEmailChange,
  resendConfirmation,
} from "../../src/modules/account/verification/verification";
import { unbanUser } from "../../src/modules/safety/runners/bans";
import { fakeMail } from "../email/helpers";
import { issueEmailLink } from "../issue-email-link";
import { limitsOff } from "../limits-posture";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  closeAccount,
  db,
  EARLIER,
  effects,
  emailsToSend,
  gatesOf,
  NOW,
  onlyRunner,
  purge,
  request,
  rethrow,
  signIn,
} from "./world";

const LINKS = "account/verification/email-links.ts";
const RUNNER = "runner@example.test";
const PURPOSES = ["verify", "change", "delete"] as const;

interface World {
  readonly userId: string;
  readonly sessionId: string;
  /**
  The link the runner has in their inbox.
  */
  readonly token: string;
  readonly isClosed: boolean;
  /**
  Everything sent since the start.
  */
  readonly mail: ReturnType<typeof fakeMail>;
}

type Start =
  | "not confirmed, and leaving"
  | "a new address asked for"
  | "closed, with a link"
  | "closed, its link run out";

const STARTS: readonly Start[] = [
  "not confirmed, and leaving",
  "a new address asked for",
  "closed, with a link",
  "closed, its link run out",
];

/**
Runs what a press leaves to `waitUntil` to its end, as the press.
*/
async function withBackground(
  press: (keepAlive: (work: Promise<unknown>) => void) => Promise<unknown>,
): Promise<void> {
  const work: Promise<unknown>[] = [];
  await press((promise) => {
    work.push(promise);
  });
  await Promise.all(work);
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the runner asks for the confirm link again",
    sites: [`${LINKS} emailLinkWrite`],
    prepare: ({ mail }) =>
      Promise.resolve(() =>
        withBackground((keepAlive) =>
          resendConfirmation(
            db,
            {
              email: RUNNER,
              visitor: { ip: undefined, posture: limitsOff() },
            },
            mail,
            { keepAlive, report: rethrow },
          ),
        ),
      ),
  },
  {
    name: "the runner asks to move to a new address",
    sites: [`${LINKS} emailLinkWrite`],
    prepare: ({ sessionId, mail }) => {
      const idempotencyKey = newUlid();
      return Promise.resolve(() =>
        withBackground(async (keepAlive) =>
          requestEmailChange(
            db,
            {
              userId: await gatesOf(sessionId).verifiedUserId(),
              sessionId,
              newEmail: "second@example.test",
              currentPassword: "hunter22",
              idempotencyKey,
              checkPassword: () => Promise.resolve({ status: "own" }),
            },
            mail,
            { keepAlive, report: rethrow, settle: () => Promise.resolve() },
          ),
        ),
      );
    },
  },
  {
    name: "the runner uses their link",
    sites: [
      `${LINKS} emailLinkSpend`,
      "account/verification/verification.ts confirmEmail",
    ],
    prepare: ({ token, sessionId, isClosed }) =>
      Promise.resolve(() =>
        isClosed
          ? confirmDeletionLink(db, token, effects)
          : confirmEmail(db, token, {
              report: rethrow,
              currentSessionId: sessionId,
            }),
      ),
  },
  {
    name: "the runner asks for deletion",
    sites: [`${LINKS} changeLinkWithdrawal`],
    prepare: ({ sessionId }) => Promise.resolve(() => request(sessionId)),
  },
  {
    name: "the Desk sends a deletion link",
    sites: [`${LINKS} claimFreshEmailLink`, `${LINKS} markLinkSent`],
    prepare: ({ userId, mail }) =>
      Promise.resolve(() =>
        sendDeletionLink(db, { userId, seenBannedAt: EARLIER }, mail),
      ),
  },
  {
    name: "the Desk's deletion link fails to send",
    sites: [`${LINKS} claimFreshEmailLink`, `${LINKS} withdrawClaimedLink`],
    prepare: ({ userId }) => {
      const broken = fakeMail();
      broken.failing(true);
      return Promise.resolve(async () => {
        try {
          await sendDeletionLink(db, { userId, seenBannedAt: EARLIER }, broken);
        } catch (error) {
          // The operator sees it, and presses again.
          if (!String(error).includes("send failed")) throw error;
        }
      });
    },
  },
  {
    name: "the Desk reopens the account",
    sites: ["account/data/deletion-link.ts reopenDeletionWrites"],
    prepare: ({ userId }) =>
      Promise.resolve(() =>
        unbanUser(userId, "operator", {
          seenBannedAt: EARLIER,
          deletion: {
            heldBy: reopenHeldBy(userId),
            writes: (database, stillBanned) =>
              reopenDeletionWrites(database, userId, stillBanned),
          },
        }),
      ),
  },
  {
    name: "the purge",
    sites: ["account/purge/purge.ts deleteAccountRows"],
    prepare: () => Promise.resolve(purge),
  },
];

/**
 * A runner with a link in their inbox: to confirm the address of an account
 * they have since asked to delete; to move to a new one, the first link
 * never used; or the Desk's, to a closed account, live or run out.
 */
async function seed(start: Start): Promise<World> {
  const runner = await onlyRunner();
  const { userId } = runner;
  let { sessionId } = runner;
  const isClosed = start.startsWith("closed");
  let token: string;
  if (start === "not confirmed, and leaving") {
    await db.update(user).set({ emailVerified: false });
    token = await issueEmailLink(db, {
      userId,
      purpose: "verify",
      email: RUNNER,
    });
    // Which signs them out, so they sign in again.
    await request(sessionId);
    sessionId = await signIn(userId);
  } else if (isClosed) {
    await closeAccount(userId, false);
    token = await issueEmailLink(db, {
      userId,
      purpose: "delete",
      email: RUNNER,
    });
    if (start === "closed, its link run out") {
      await db.update(emailVerifications).set({ expiresAt: NOW - 1 });
    }
  } else {
    await issueEmailLink(db, { userId, purpose: "verify", email: RUNNER });
    token = await issueEmailLink(db, {
      userId,
      purpose: "change",
      email: "first@example.test",
    });
  }
  vi.setSystemTime(NOW * 1000);
  return { userId, sessionId, token, isClosed, mail: fakeMail() };
}

/**
 * The subject of each email sent whose link still works. An email with no
 * link that works is left out: a Resend that a confirmation overtakes sends
 * none, where one of the two orders sends a link already used and the other
 * says there is an account.
 */
async function workingLinks({ mail }: World): Promise<string[]> {
  const said: string[] = [];
  for (const { subject, html = "" } of mail.sent) {
    const token = /token=([\w.-]+)/u.exec(html)?.[1];
    const link = await readEmailLink(db, token, PURPOSES);
    if (link !== undefined && link.usedAt === undefined) said.push(subject);
  }
  return said.toSorted((a, b) => a.localeCompare(b));
}

async function stateOf(world: World): Promise<string> {
  // Not an email, so read here and taken out of the owed emails' way.
  const catalogue = await db
    .delete(outbox)
    .where(eq(outbox.kind, "product_link"))
    .returning({ payload: outbox.payload });
  const [users, profiles, deletions, sessions, links] = await db.batch([
    db.select({ email: user.email, is: user.emailVerified }).from(user),
    db.select({ closed: userProfiles.bannedAt }).from(userProfiles),
    db.select().from(accountDeletions),
    db.select({ of: session.userId }).from(session),
    db
      .select({
        userId: emailVerifications.userId,
        purpose: emailVerifications.purpose,
        email: emailVerifications.email,
        expiresAt: emailVerifications.expiresAt,
        usedAt: emailVerifications.usedAt,
      })
      .from(emailVerifications)
      .orderBy(emailVerifications.purpose),
  ]);
  return JSON.stringify(
    {
      users,
      profiles,
      deletions,
      sessions,
      links,
      catalogue,
      working: await workingLinks(world),
      owed: await emailsToSend(),
    },
    undefined,
    1,
  ).replaceAll(world.userId, "RUNNER");
}

describeWriters("emailVerifications", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf,
  rows: () => db.select().from(emailVerifications),
});
