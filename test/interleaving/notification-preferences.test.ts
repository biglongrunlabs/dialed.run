/**
 * Every writer of `notification_preferences`, run in every gap of every
 * other (#1595, design 502).
 */
import { vi } from "vitest";

import { user } from "../../src/db/schema-auth";
import { notificationPreferences } from "../../src/db/schema-core";
import { switchByLink } from "../../src/modules/email/landing";
import {
  emailSwitchOf,
  setEmailPreference,
} from "../../src/modules/email/preferences";
import { unsubscribeUrl } from "../../src/modules/email/unsubscribe";
import { ORIGIN, SECRET } from "../email/helpers";
import { describeWriters, type RegisteredWriter } from "./registry";
import { db, gatesOf, leftIn, NOW, onlyRunner, purge, request } from "./world";

const SITE = "email/preferences.ts setEmailPreference";

interface World {
  readonly userId: string;
  readonly sessionId: string;
  readonly seenRevision: number;
}

/**
The switch on the settings screen, as `saveNotificationSettingsFn` has it.
*/
function onSettings(isOn: boolean): RegisteredWriter<World>["prepare"] {
  return ({ sessionId, seenRevision }) =>
    Promise.resolve(async () =>
      setEmailPreference(
        db,
        await gatesOf(sessionId).requireUserId(),
        "run_reminder",
        isOn,
        seenRevision,
      ),
    );
}

/**
The search of the link in a reminder email, which is all its page asks for.
*/
async function linkOf(userId: string): Promise<unknown> {
  const url = await unsubscribeUrl(ORIGIN, SECRET, userId, "run_reminder");
  return Object.fromEntries(new URL(url).searchParams);
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the switch turned on",
    sites: [SITE],
    prepare: onSettings(true),
  },
  {
    name: "the switch turned off",
    sites: [SITE],
    prepare: onSettings(false),
  },
  {
    name: "the email's Unsubscribe",
    sites: [SITE],
    prepare: async ({ userId }) => {
      const link = await linkOf(userId);
      return () => switchByLink(db, SECRET, link, false);
    },
  },
  {
    name: "the email's page turns it back on",
    sites: [SITE],
    prepare: async ({ userId, seenRevision }) => {
      const link = await linkOf(userId);
      return () => switchByLink(db, SECRET, link, true, seenRevision);
    },
  },
  {
    name: "the purge",
    sites: ["account/purge/purge.ts deleteAccountRows"],
    prepare: () => Promise.resolve(purge),
  },
];

type Start = "never set" | "on" | "off" | "off, and leaving";

const STARTS: readonly Start[] = ["never set", "on", "off", "off, and leaving"];

async function seed(start: Start): Promise<World> {
  const runner = await onlyRunner([notificationPreferences]);
  const { userId, sessionId } = runner;
  if (start !== "never set") {
    await setEmailPreference(db, userId, "run_reminder", start === "on");
  }
  if (start === "off, and leaving") await request(sessionId);
  const { revision } = await emailSwitchOf(db, userId, "run_reminder");
  vi.setSystemTime(NOW * 1000);
  return { ...runner, seenRevision: revision };
}

describeWriters("notificationPreferences", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: ({ userId }) =>
    leftIn([notificationPreferences, user], { RUNNER: userId }),
  rows: () => db.select().from(notificationPreferences),
  // The link is read, the purge takes the account, and the switch is then
  // written for a runner who is gone. No later purge clears that row.
  known: {
    "off, and leaving: the email's Unsubscribe, while the purge": [
      {
        gap: 1,
        left: [
          JSON.stringify({
            userId: "RUNNER",
            kind: "run_reminder",
            email: false,
            updatedAt: NOW,
            revision: 1,
          }),
          // No account.
          "",
        ].join("\n--\n"),
      },
    ],
  },
});
