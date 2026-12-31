/**
 * Every writer of `invite_codes`, run in every gap of every other (#1595,
 * design 502).
 */
import { eq } from "drizzle-orm";
import { vi } from "vitest";

import { user } from "../../src/db/schema-auth";
import {
  accessRequests,
  inviteCodes,
  inviteRedemptions,
} from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import {
  createInviteCode,
  inviteFromRequest,
  restoreInviteCode,
  revokeInviteCode,
} from "../../src/modules/account/access/invites";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  db,
  EARLIER,
  effects,
  emailsToSend,
  leftIn,
  named,
  NOW,
  onlyRunner,
  purge,
  request,
} from "./world";

const OPERATOR = "operator";
const RUNNER = "runner@example.test";
const INVITES = "account/access/invites.ts";

interface World {
  readonly userId: string;
  readonly codeId: string;
  readonly requestId: string;
  /**
  What D7 showed of the code when Revoke was offered, and what the Revoke
  that Undo is for answered.
  */
  readonly revokes: number;
  readonly undoes: number;
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the Desk makes a code",
    sites: [`${INVITES} createInviteCode`],
    prepare: () => {
      const idempotencyKey = newUlid();
      return Promise.resolve(() =>
        createInviteCode(db, {
          operatorId: OPERATOR,
          label: `for ${RUNNER}`,
          maxUses: 1,
          idempotencyKey,
        }),
      );
    },
  },
  {
    name: "the Desk answers a request",
    sites: [`${INVITES} codeForRequest`],
    prepare: ({ requestId }) =>
      Promise.resolve(() =>
        inviteFromRequest(
          db,
          { operatorId: OPERATOR, requestId, updatedAt: EARLIER },
          effects,
        ),
      ),
  },
  {
    name: "the Desk revokes the code",
    sites: [`${INVITES} revokeInviteCode`],
    prepare: ({ codeId, revokes }) =>
      Promise.resolve(() =>
        revokeInviteCode(db, { id: codeId, revision: revokes }),
      ),
  },
  {
    name: "the Desk undoes a revoke",
    sites: [`${INVITES} restoreInviteCode`],
    prepare: ({ codeId, undoes }) =>
      Promise.resolve(() =>
        restoreInviteCode(db, { id: codeId, revision: undoes }),
      ),
  },
  {
    name: "the purge",
    sites: [
      "account/purge/purge.ts forgetAddress",
      "account/purge/purge.ts forgetRedeemedLabel",
    ],
    prepare: () => Promise.resolve(purge),
  },
];

type Start = "working" | "revoked" | "working, and its runner leaving";

const STARTS: readonly Start[] = [
  "working",
  "revoked",
  "working, and its runner leaving",
];

/**
 * A code its operator labelled with the runner's address, which the runner
 * signed up with, and a request for access from the same address. A
 * working one was revoked and restored before, so a late Undo has a
 * revoke to be about.
 */
async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    accessRequests,
    inviteRedemptions,
    inviteCodes,
  ]);
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
  const codeId = newUlid();
  const requestId = newUlid();
  const isRevoked = start === "revoked";
  await db.batch([
    db.insert(inviteCodes).values({
      id: codeId,
      code: "RUNNERS1",
      label: `for ${RUNNER}`,
      maxUses: 2,
      createdBy: OPERATOR,
      createdAt: EARLIER,
      revokedAt: isRevoked ? EARLIER : undefined,
      revision: isRevoked ? 1 : 2,
    }),
    db.insert(inviteRedemptions).values({
      userId,
      codeId,
      email: RUNNER,
      heldUntil: EARLIER,
      redeemedAt: EARLIER,
      confirmedAt: EARLIER,
    }),
    db.insert(accessRequests).values({
      id: requestId,
      email: RUNNER,
      createdAt: EARLIER,
      updatedAt: EARLIER,
    }),
  ]);
  if (start === "working, and its runner leaving") await request(sessionId);
  vi.setSystemTime(NOW * 1000);
  return {
    userId,
    codeId,
    requestId,
    revokes: isRevoked ? 0 : 2,
    undoes: 1,
  };
}

describeWriters("inviteCodes", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ userId, codeId, requestId }) =>
    [
      await leftIn([inviteCodes, inviteRedemptions, accessRequests, user], {
        RUNNER: userId,
        CODE: codeId,
        REQUEST: requestId,
      }),
      named(JSON.stringify(await emailsToSend()), {}),
    ].join("\n--\n"),
  rows: () => db.select().from(inviteCodes),
});
