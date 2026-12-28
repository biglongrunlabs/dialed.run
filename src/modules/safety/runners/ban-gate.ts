/**
 * Sign-in stops working for a banned runner.
 *
 * **Checked where a session is created, not where one is read:** every way in
 * passes through there, any provider added later included. A check on each
 * read would be one per gate, and one would be forgotten.
 *
 * **A Better Auth plugin**, because a plugin can bring its own
 * `databaseHooks`, so the auth factory need not know what a ban is.
 */
import { eq } from "drizzle-orm";
import type { BetterAuthPlugin } from "better-auth";
import { APIError } from "better-auth/api";

import { session as sessions } from "../../../db/schema-auth";
import { primaryCoreDb } from "../../../env";
import { ACCOUNT_CLOSED_CODE } from "../../../lib/contracts/access";
import { banStateOf, type BanState } from "./bans";

/**
The ban as the primary has it: a replica a moment behind would let a runner just banned in.
*/
function primaryBanStateOf(userId: string): Promise<BanState> {
  return banStateOf(userId, primaryCoreDb());
}

async function dropSession(sessionId: string): Promise<void> {
  await primaryCoreDb().delete(sessions).where(eq(sessions.id, sessionId));
}

function closed(): APIError {
  return new APIError("FORBIDDEN", { code: ACCOUNT_CLOSED_CODE });
}

/**
 * The plugin. `stateOf` is injectable for tests.
 *
 * The refusal carries a code (`ACCOUNT_CLOSED_CODE`), because a 403 alone does
 * not tell the sign-in form the account is closed. **The code and nothing
 * else:** Better Auth forwards a refusal's message into Google's error
 * redirect URL, which lands in browser history and request logs, so never the
 * reason or the date.
 *
 * **Checked again once the session exists.** A ban can land between the first
 * check and the insert, after its batch deleted the runner's sessions. Either
 * that batch runs after the insert and deletes the session, or the second read
 * sees the ban.
 */
export function banGate(
  stateOf: (userId: string) => Promise<BanState> = primaryBanStateOf,
): BetterAuthPlugin {
  return {
    id: "ban-gate",
    init: () => ({
      options: {
        databaseHooks: {
          session: {
            create: {
              before: async (session: { userId: string }) => {
                const state = await stateOf(session.userId);
                if (!state.banned) return;
                throw closed();
              },
              after: async (session: { id: string; userId: string }) => {
                const state = await stateOf(session.userId);
                if (!state.banned) return;
                await dropSession(session.id);
                throw closed();
              },
            },
          },
        },
      },
    }),
  };
}
