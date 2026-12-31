/**
 * Auth factory — pure of bindings so tests and tooling can construct it.
 * The singleton wired to real bindings lives in index.ts.
 */
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";
import { z } from "zod";

import * as authSchema from "../../db/schema-auth";
import { newUlid } from "../../lib/ids";
import { isLocalHttpOrigin } from "../../lib/local-hosts";
import { textUpTo } from "../../lib/sized";
import { changeLinkWithdrawal, type AuthMail } from "../account/verification";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../lib/contracts";
import { outboxInsertWhere, oweOutbox } from "../ops/outbox";
import {
  admitSignUp,
  claimInvite,
  type AccessGate,
  type HookRequest,
} from "./access-hook";
import { AUTH_COPY } from "./auth-copy";
import { CLOSED_AUTH_PATHS } from "./closed-paths";
import { clearSignInTries, countSignInTry } from "./sign-in-limit";
import { authErrors, authLogger } from "./auth-logs";
import { cutUserAgent, endOldestSessions } from "./session-cap";
import {
  cappedRenewal,
  madeOfRenewed,
  WEB_SESSION,
  type SessionLife,
} from "./session-life";
import { countSocialStart, holdSocialBody } from "./social-body";
import {
  BREACHED_CODE,
  CHANGE_PASSWORD_PATH,
  newPasswordIn,
  type BreachVerdict,
} from "./breached-password";
import { LimitsPosture } from "../ops/limits";

export interface AuthConfig {
  db: ReturnType<typeof drizzle>;
  /**
   * `undefined` when the binding is unset: `signingSecret` refuses it.
   */
  secret: string | undefined;
  /**
   * The deployment's origin: `deploymentOrigin` refuses an unset one, or
   * one the limiter and the `__Host-` cookies would quietly be off for.
   */
  baseUrl: string | undefined;
  /** Absent when the deployment has no Google credentials — email/password
   *  still works (CLAUDE.md law 5). */
  google?: { clientId: string; clientSecret: string } | undefined;
  /** Framework cookie plugin — injected so this file never imports
   *  TanStack Start internals (which the vitest workers pool can't load). */
  plugins?: BetterAuthPlugin[] | undefined;
  /**
   * Breach screening for a new password (NIST SP 800-63B §3.1.1.2), and where a
   * screen that could not answer is reported. Required, so no construction can
   * quietly skip it.
   */
  passwordScreen: {
    verdict: (password: string) => Promise<BreachVerdict>;
    report: (error: unknown, context: Record<string, string>) => void;
  };
  /**
   * The emails auth sends (ACC-3, ACC-4). Required, so no construction can
   * quietly send nothing.
   */
  mail: AuthMail;
  /**
   * Keeps the Worker alive for work the answer does not wait on. Every email
   * auth sends goes through it, so a reset or a sign-up answers in the same
   * time whether or not the address has an account.
   */
  background: (work: Promise<unknown>) => void;
  /**
   * The way in (ACC-5, `./access-hook`). Required, so no construction can leave
   * the door open by forgetting it.
   */
  access: AccessGate;
  /**
   * How long a session lives, renews and may live at most
   * (`./session-life`): the web's (`WEB_SESSION`) when left out.
   */
  session?: SessionLife | undefined;
}

/**
 * The before-hook's half that screens a new password on sign-up, on a
 * password change and on a reset.
 *
 * **Fails open** (law 5): a screen that times out or errors lets the
 * request through and reports it — sign-up is the primary action and the
 * screen is secondary. Only a positive match refuses, as a 400 carrying
 * `BREACHED_CODE`, which the form lands on the Password field.
 */
async function screenPassword(
  screen: AuthConfig["passwordScreen"],
  ctx: HookRequest,
): Promise<void> {
  const password = newPasswordIn(ctx.path, ctx.body);
  if (password === undefined) return;
  const verdict = await screen.verdict(password);
  // A clean password, the common answer, reads no further.
  if (verdict === "clean") return;
  if (verdict === "breached") {
    throw new APIError("BAD_REQUEST", {
      code: BREACHED_CODE,
      message: AUTH_COPY.passwordBreached,
    });
  }
  // `unknown`, the one verdict left.
  screen.report(new Error("password breach screen did not answer"), {
    path: ctx.path,
  });
}

const RESET_PATH = "/reset-password";

/**
Better Auth's Sign out everywhere, as its hooks name it.
*/
const REVOKE_SESSIONS_PATH = "/revoke-sessions";

/**
 * Better Auth's endpoints that end every session a runner has: Sign out
 * everywhere, a reset and a password change.
 */
function doesEndEverySession(path: string | undefined): boolean {
  return (
    path === REVOKE_SESSIONS_PATH ||
    path === RESET_PATH ||
    path === CHANGE_PASSWORD_PATH
  );
}

/**
 * The before-delete hook for sessions. Where an endpoint is ending all of
 * a runner's, they go here, in one batch with the runner's open
 * change-email link: these are what a runner presses when they think
 * someone else got in, and a change that someone asked for must not
 * outlive it. A new link is held to the session that asks for it
 * (`requestEmailChange`), so none follows it.
 *
 * Better Auth runs this once per session it found; the first run ends them
 * all, and `ended` keeps the rest from asking again.
 *
 * Not for a session that has run out, which Better Auth deletes as it
 * reads one, in any endpoint: its cookie signs nobody out.
 */
async function endSessionsWithLink(
  db: AuthConfig["db"],
  ended: WeakSet<object>,
  row: Readonly<{ userId: string; expiresAt: Date }>,
  ctx: Readonly<{ path?: string | undefined }> | null,
): Promise<void> {
  if (
    !ctx ||
    ended.has(ctx) ||
    !doesEndEverySession(ctx.path) ||
    row.expiresAt < new Date()
  )
    return;
  await db.batch([
    // batch-unguarded -- the session may have logged out since Better Auth
    // read it, and the withdrawal after this is right with none left
    db
      .delete(authSchema.session)
      .where(eq(authSchema.session.userId, row.userId)),
    changeLinkWithdrawal(db, row.userId),
  ]);
  ended.add(ctx);
}

/**
 * Sign out everywhere withdraws the open change-email link by its runner
 * too, before the sessions end and after: `endSessionsWithLink` needs a
 * session to end, and this must hold where the last one has just logged
 * out. No session on the request, nothing to do: the endpoint refuses it.
 */
async function withdrawChangeOnSignOutEverywhere(
  db: AuthConfig["db"],
  ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
): Promise<void> {
  if (ctx.path !== REVOKE_SESSIONS_PATH) return;
  const session = await getSessionFromCtx(ctx);
  if (session === null) return;
  await changeLinkWithdrawal(db, session.user.id);
}

/**
 * A reset's token, as the app's own page sends it: in the body, and no
 * longer than any token of Better Auth's (24 characters).
 */
function resetBody() {
  return z.object({ token: textUpTo(RESET_TOKEN_MAX) });
}
const RESET_TOKEN_MAX = 128;

/**
 * A reset withdraws the runner's open change-email link before anything
 * else, since a runner signed in nowhere has no session for it to go with.
 * The runner is the one the token names; a token that names nobody, or has
 * run out, withdraws nothing, and the endpoint refuses it.
 */
async function withdrawChangeOnReset(
  db: AuthConfig["db"],
  ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
): Promise<void> {
  if (ctx.path !== RESET_PATH) return;
  const body = resetBody().safeParse(ctx.body);
  if (!body.success) return;
  const reset = await ctx.context.internalAdapter.findVerificationValue(
    `reset-password:${body.data.token}`,
  );
  if (!reset || reset.expiresAt < new Date()) return;
  await changeLinkWithdrawal(db, reset.value);
}

/**
 * Better Auth's cookies on an https origin (SA-M35, design 230): named
 * `__Host-`, which a browser keeps only as this host set it (`Secure`,
 * `Path=/`, no `Domain`), so no other host under the domain can set a
 * cookie this host then reads. Better Auth's own `useSecureCookies` would
 * put `__Secure-` in front of any name, which allows a `Domain`; so it is
 * off, the prefix is the name's, and `secure` is set on every cookie it
 * writes. On plain http nothing changes: no prefix, no `Secure`.
 */
export const HOST_ONLY_COOKIES = {
  cookiePrefix: "__Host-better-auth",
  defaultCookieAttributes: { secure: true },
} as const;

/**
 * How auth behaves, decided by the deployment's own origin and not by
 * `NODE_ENV`, which Better Auth reads by default and a Worker does not have.
 *
 * An `https` origin gets the `__Host-` cookies and the rate limits. Anything
 * else (local dev, CI) gets neither: a browser refuses a secure cookie over
 * plain http, and e2e signs up many accounts from one address in seconds.
 *
 * `limits` is that same reading, for a flow that may skip a count when the
 * limits are off.
 */
export function deploymentPosture(baseUrl: string | undefined): {
  secureCookies: boolean;
  rateLimited: boolean;
  limits: LimitsPosture;
} {
  const limits = LimitsPosture.ofOrigin(baseUrl);
  const isHttps = limits.isLimited;
  return { secureCookies: isHttps, rateLimited: isHttps, limits };
}

/**
 * An origin auth may run on: an https one, spelled as `deploymentPosture`
 * reads it, or plain http on this machine. An origin and nothing else,
 * spelled as the URL standard spells it: every email link is built on it,
 * so a path, a trailing `/`, a query or a fragment would point each one
 * somewhere wrong (#1288).
 */
function isServedOrigin(origin: string): boolean {
  if (!URL.canParse(origin) || new URL(origin).origin !== origin) return false;
  if (deploymentPosture(origin).secureCookies) return true;
  return isLocalHttpOrigin(origin);
}

/**
 * The deployment's origin, or no auth instance at all. Anything but an https
 * origin turns the limiter and the `__Host-` cookies off, so an unset, blank or
 * other value stops the instance being built, and so the Worker serving
 * anything. Plain http is allowed only on this machine.
 */
export function deploymentOrigin(origin: string | undefined): string {
  if (origin === undefined || origin.trim() === "") {
    throw new Error("BETTER_AUTH_URL is not set: auth will not start");
  }
  if (!isServedOrigin(origin)) {
    throw new Error(
      "BETTER_AUTH_URL is not an https origin, or http on this machine: auth will not start",
    );
  }
  return origin;
}

/**
 * The secret every token and cookie Better Auth signs is signed with, or
 * no auth instance at all.
 *
 * Better Auth answers an empty secret with a fixed fallback of its own
 * and refuses that fallback only under `NODE_ENV=production`, which a
 * Worker does not have. So the refusal is ours: an unset or blank
 * `BETTER_AUTH_SECRET` stops the instance being built, which stops the
 * Worker serving anything, rather than starting on a secret everyone
 * can read.
 */
function signingSecret(secret: string | undefined): string {
  if (secret === undefined || secret.trim() === "") {
    throw new Error("BETTER_AUTH_SECRET is not set: auth will not start");
  }
  return secret;
}

/**
 * A date as the `user` table stores it: `integer` in timestamp mode keeps
 * whole seconds.
 */
function toWholeSecond(date: Date): Date {
  return new Date(Math.floor(date.getTime() / 1000) * 1000);
}

/**
 * The Google provider, or `undefined` without credentials (law 5:
 * email/password still works). Both halves must be set: half a credential would
 * fail at the redirect, not at boot.
 *
 * Here, not in ./instance, because that file reads bindings, which a test
 * inside the isolate cannot change.
 */
export function googleCredentials(
  clientId: string | undefined,
  clientSecret: string | undefined,
): AuthConfig["google"] {
  return clientId === undefined || clientSecret === undefined
    ? undefined
    : { clientId, clientSecret };
}

/**
 * What Better Auth would keep of an OAuth grant, kept as nothing (legal C4). By
 * default it writes Google's access, refresh and ID tokens to the `account`
 * row. Nothing here reads them, and Google's OAuth 2.0 Policies say to delete
 * tokens you do not need, so they are never stored.
 *
 * On every account write, not only Google's: a token refresh updates a row
 * without saying whose provider it is, and email/password accounts carry no
 * tokens.
 *
 * `undefined`, not NULL: the hook's data is spread over Better Auth's, and its
 * adapter skips an `undefined` field, so these columns are never written and
 * stay NULL.
 */
const NO_PROVIDER_TOKENS = {
  accessToken: undefined,
  refreshToken: undefined,
  idToken: undefined,
  accessTokenExpiresAt: undefined,
  refreshTokenExpiresAt: undefined,
};

function withoutProviderTokens(): Promise<{
  data: typeof NO_PROVIDER_TOKENS;
}> {
  return Promise.resolve({ data: NO_PROVIDER_TOKENS });
}

/**
 * A reset link's life: an hour (ACC-4). Shorter than a confirm link's day
 * because this one hands over the account.
 */
export const RESET_LINK_TTL_S = 60 * 60;

export function createAuth({
  db,
  secret,
  baseUrl,
  google,
  plugins,
  passwordScreen,
  mail,
  background,
  access,
  session: life = WEB_SESSION,
}: AuthConfig) {
  const origin = deploymentOrigin(baseUrl);
  const posture = deploymentPosture(origin);
  const ended = new WeakSet();
  return betterAuth({
    secret: signingSecret(secret),
    telemetry: { enabled: false },
    // Its lines and its endpoints' errors, without a failed statement's
    // bound values (`./auth-logs`).
    logger: authLogger(),
    onAPIError: authErrors(),
    // Every routed endpoint the app does not call from the browser is
    // answered 404 (`./closed-paths`). Change password among them is ours
    // (`./change-password`, R-124): the per-runner count on tries at the
    // current password runs before Better Auth's endpoint is called. Only
    // the router reads this list, so the server-side
    // `auth.api.changePassword` and `auth.api.verifyPassword` still work.
    disabledPaths: [...CLOSED_AUTH_PATHS],
    baseURL: origin,
    // Said here, not left to Better Auth's defaults (design 370 §A3): the
    // web's and the app's sessions share a table and live apart.
    session: { expiresIn: life.expiresIn, updateAge: life.updateAge },
    // Better Auth's own limits for its sensitive paths, per address (sign-in
    // and sign-up: 3 per 10 s; a reset request: 3 per minute), and 100 per
    // minute elsewhere, with the counters in D1 so every isolate shares them.
    rateLimit: {
      enabled: posture.rateLimited,
      storage: "database",
      window: 60,
      max: 100,
    },
    advanced: {
      useSecureCookies: false,
      ...(posture.secureCookies && HOST_ONLY_COOKIES),
      // Cloudflare's edge sets this, and a client cannot: the one address
      // worth keying a limit on. Better Auth's default reads
      // X-Forwarded-For, which a client can write.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      backgroundTasks: { handler: background },
    },
    // Reset tokens are stored as their hash, like our own email links: a
    // leaked database hands nobody a live reset link.
    verification: { storeIdentifier: "hashed" },
    database: drizzleAdapter(db, {
      // Equivalent mutant: an unrecognised provider falls back to no
      // dialect-specific handling, which D1 wants anyway, so `""` and
      // `"sqlite"` behave alike. A wrong recognised one fails loudly.
      // Stryker disable next-line StringLiteral
      provider: "sqlite",
      schema: authSchema,
    }),
    emailAndPassword: {
      enabled: true,
      // The schema's floor, not a second copy of it: the form refuses a
      // short password before the round trip, and this is what makes the
      // server refuse the same one when the form is bypassed.
      minPasswordLength: PASSWORD_MIN_LENGTH,
      // And its ceiling, Better Auth's own default, said here so the forms'
      // `PASSWORD_MAX_LENGTH` and the server cannot drift apart.
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      // Sign-up signs nobody in: a new address and a registered one must get
      // the same answer, and a session would tell them apart. Better Auth then
      // answers both alike, and calls `onExistingUserSignUp` for a registered
      // one instead of making an account.
      autoSignIn: false,
      // What Better Auth answers a registered address with: the user a new
      // account's answer carries, as the create hook and the column leave
      // it (`claimInvite`: no name, and a ULID when invite-only; the
      // `user` table's dates: whole seconds). Pinned against a real
      // sign-up's answer in `test/auth/create-auth.test.ts`.
      // The app declares no additional user fields, so there are none to
      // carry over.
      customSyntheticUser: ({ coreFields, id }) => {
        const at = toWholeSecond(coreFields.createdAt);
        return {
          ...coreFields,
          name: "",
          createdAt: at,
          updatedAt: at,
          id: access.isInviteOnly ? newUlid() : id,
        };
      },
      onExistingUserSignUp: ({ user }) => mail.existingAccount(user),
      // ACC-4. Better Auth's reset: single use, its row deleted when
      // spent; the link lives an hour, and a reset signs every session
      // out, so a stolen session does not outlive the password it rode in
      // on.
      sendResetPassword: ({ user, token }) => mail.resetPassword(user, token),
      resetPasswordTokenExpiresIn: RESET_LINK_TTL_S,
      revokeSessionsOnPasswordReset: true,
      // A spent reset link proves the runner reads that inbox, so it confirms
      // the address, and owes a confirmation's product link. Only when this
      // reset is what confirms it: the insert reads the row before the update
      // beside it.
      onPasswordReset: async ({ user }) => {
        const account = eq(authSchema.user.id, user.id);
        const productLink = oweOutbox({
          kind: "product_link",
          payload: { userId: user.id },
        });
        await db.batch([
          outboxInsertWhere(db, productLink, {
            table: authSchema.user,
            where: sql`${authSchema.user.id} = ${user.id} AND ${authSchema.user.emailVerified} = 0`,
          }),
          db
            .update(authSchema.user)
            .set({ emailVerified: true })
            .where(account),
          // A change asked for before the reset moves the account no more.
          changeLinkWithdrawal(db, user.id),
        ]);
      },
    },
    // The confirm link goes out once the account exists. Only an email
    // sign-up needs one: Google's accounts come confirmed (round 26 #11,
    // "Google accounts skip Au4").
    databaseHooks: {
      user: {
        create: {
          // No name, and (invite-only) a code spent: `claimInvite`.
          before: claimInvite(access),
          after: async (user) => {
            // The code's use is the account's for good now, even if the
            // account is deleted later, and the terms it was made under are
            // recorded. Awaited: it is one small batch, and until it lands
            // the address alone holds the use.
            await access.confirm(user.id);
            // Better Auth's own sends go through `backgroundTasks`; this
            // one, in a hook it awaits, is handed to the background too.
            if (!user.emailVerified) background(mail.newAccount(user));
          },
        },
      },
      session: {
        create: {
          before: (row) => Promise.resolve(cutUserAgent(row)),
          after: (row) => endOldestSessions(db, row),
        },
        delete: {
          before: (row, ctx) => endSessionsWithLink(db, ended, row, ctx),
        },
        // A renewal never carries a capped session past its cap: the
        // session being renewed is the one Better Auth has just read.
        update: {
          before: (data, ctx) =>
            Promise.resolve(cappedRenewal(life.cap, data, madeOfRenewed(ctx))),
        },
      },
      account: {
        create: { before: withoutProviderTokens },
        update: { before: withoutProviderTokens },
      },
    },
    // Google signs in only to an account it is already a login of. An
    // address whose account was made with a password is refused as
    // `account_not_linked` (owner, 2026-11-15): the runner logs in with the
    // password, or resets it, and the band says so (`googleRefusals()`).
    account: { accountLinking: { disableImplicitLinking: true } },
    // Google makes an account only when Au2 asks it to (`requestSignUp`),
    // which is where Turnstile and the code are checked; from the log-in
    // page an unknown Google address is refused, not signed up.
    ...(google !== undefined && {
      socialProviders: {
        google: {
          ...google,
          disableImplicitSignUp: true,
          // No refresh token is asked for (legal C4). Better Auth sends no
          // `access_type` by default, which Google reads as online; saying
          // so keeps a later default from asking for offline access.
          accessType: "online",
        },
      },
    }),
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // A Google press carries only what the app's own press sends.
        const press = holdSocialBody(ctx);
        // The password first: a breached one is the form's to fix
        // whatever the code says. Then the way in.
        await screenPassword(passwordScreen, ctx);
        await admitSignUp(access, ctx);
        await withdrawChangeOnSignOutEverywhere(db, ctx);
        await withdrawChangeOnReset(db, ctx);
        await countSignInTry(db, ctx);
        // Last, so a press the way in refused is not counted as a start.
        await countSocialStart(db, ctx.context.socialProviders, press);
      }),
      after: createAuthMiddleware(async (ctx) => {
        await withdrawChangeOnSignOutEverywhere(db, ctx);
        await clearSignInTries(db, ctx);
      }),
    },
    plugins: plugins ?? [],
  });
}
