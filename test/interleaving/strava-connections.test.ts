/**
 * Every writer of `strava_connections`, run in every gap of every other
 * (#1595, design 502).
 */
import { vi } from "vitest";

import { user } from "../../src/db/schema-auth";
import {
  accountDeletions,
  gaveUp,
  notifications,
  stravaConnections,
  stravaRevocations,
} from "../../src/db/schema-core";
import { deauthorizeAthlete } from "../../src/modules/runs/strava/deauthorize";
import {
  connectFromCallback,
  disconnectStravaAndTell,
} from "../../src/modules/runs/strava/oauth";
import { oweInCore } from "../queue-fakes";
import { describeWriters, type RegisteredWriter } from "./registry";
import {
  closeAccount,
  db,
  EARLIER,
  emailsToSend,
  gatesOf,
  leftIn,
  NOW,
  onlyRunner,
  purge,
  request,
  rethrow,
} from "./world";

const ATHLETE_ONE = "athlete one";
const ATHLETE_TWO = "athlete two";
const ASKS = "the runner asks for deletion";
const CLOSES = "the Desk closes the account for age";

const REMOVAL = "runs/strava/deauthorize.ts revocationAndRemoval";

interface World {
  readonly userId: string;
  readonly sessionId: string;
}

/**
A callback back from Strava, for one athlete, as `completeStravaConnectFn`
has it.
*/
function connect(athleteId: string): RegisteredWriter<World> {
  const api = {
    exchangeCode: () =>
      Promise.resolve({ athleteId, refreshToken: `of ${athleteId}` }),
    revoke: () => Promise.reject(new Error("a connect never revokes")),
  };
  const callback = { code: "code", state: "nonce", expectedState: "nonce" };
  return {
    name: `the runner connects ${athleteId}`,
    sites: ["runs/strava/oauth.ts completeStravaConnect"],
    prepare: ({ sessionId }) =>
      Promise.resolve(async () =>
        connectFromCallback(
          db,
          api,
          await gatesOf(sessionId).requireUserId(),
          callback,
          rethrow,
        ),
      ),
  };
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  connect(ATHLETE_ONE),
  connect(ATHLETE_TWO),
  {
    name: "the runner disconnects",
    sites: [REMOVAL],
    prepare: ({ sessionId }) =>
      Promise.resolve(async () =>
        disconnectStravaAndTell(
          db,
          undefined,
          await gatesOf(sessionId).requireUserId(),
          rethrow,
          oweInCore,
          { connectedAt: EARLIER },
        ),
      ),
  },
  {
    name: "Strava says the runner disconnected there",
    sites: [REMOVAL],
    prepare: () =>
      Promise.resolve(() =>
        deauthorizeAthlete(db, ATHLETE_ONE, NOW - 60, oweInCore),
      ),
  },
  {
    name: ASKS,
    sites: [REMOVAL],
    prepare: ({ sessionId }) => Promise.resolve(() => request(sessionId)),
  },
  {
    name: CLOSES,
    sites: [REMOVAL],
    prepare: ({ userId }) => Promise.resolve(() => closeAccount(userId, true)),
  },
  {
    name: "the purge",
    sites: ["account/purge/purge.ts deleteAccountRows", REMOVAL],
    prepare: () => Promise.resolve(purge),
  },
];

type Start = "not connected" | "connected" | "connected, and leaving";

const STARTS: readonly Start[] = [
  "not connected",
  "connected",
  "connected, and leaving",
];

async function seed(start: Start): Promise<World> {
  const runner = await onlyRunner();
  // The request disconnects Strava, so a leaving runner is connected only
  // when a callback let in before it lands after it: the row below.
  if (start === "connected, and leaving") await request(runner.sessionId);
  if (start !== "not connected") {
    await db.insert(stravaConnections).values({
      userId: runner.userId,
      athleteId: ATHLETE_ONE,
      refreshToken: "of athlete one",
      connectedAt: EARLIER,
    });
  }
  vi.setSystemTime(NOW * 1000);
  return runner;
}

describeWriters("stravaConnections", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: async ({ userId }) =>
    [
      await leftIn(
        [stravaConnections, notifications, gaveUp, accountDeletions, user],
        { RUNNER: userId },
      ),
      // What Strava is owed a revoke of. When it came to be owed is no
      // difference between two orders.
      JSON.stringify(
        await db
          .select({ of: stravaRevocations.refreshToken })
          .from(stravaRevocations)
          .orderBy(stravaRevocations.refreshToken),
      ),
      JSON.stringify(await emailsToSend()),
    ].join("\n--\n"),
  rows: () => db.select().from(stravaConnections),
  // The callback is let in, and the account is closed or asked to be
  // deleted while Strava answers it. Both disconnect Strava, and the
  // connection then lands after them: it stands until the purge.
  known: ["not connected", "connected"].flatMap((start) =>
    [ATHLETE_ONE, ATHLETE_TWO].flatMap((athlete) =>
      [ASKS, CLOSES].map(
        (leaves) => `${start}: the runner connects ${athlete}, while ${leaves}`,
      ),
    ),
  ),
});
