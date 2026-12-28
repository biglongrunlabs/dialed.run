import { z } from "zod";

import {
  ACCESS_CODES,
  ACCESS_HEADERS,
  ACCOUNT_CLOSED_CODE,
  INVITE_COPY,
  REGION_BLOCKED_CODE,
  signInLimitedCode,
  signInLimitedMessage,
} from "../../lib/contracts/access";
import {
  AGE_CODES,
  AGE_COPY,
  BIRTH_DATE_HEADER,
} from "../../lib/contracts/age";
import { forgetSession } from "../../lib/browser/session-memo";
import { LAST_SECOND } from "../../lib/sized";
import {
  AUTH_COPY,
  AccessRefused,
  AccountClosedRefusal,
  AuthRejected,
  googleRefusals,
  AUTH_KICKER,
  ageRefused,
  regionRefused,
  turnstileRefused,
} from "./auth-copy";
import { BREACHED_CODE } from "./breached-password";

/**
 * Signing in and signing up, as promises that reject.
 *
 * Better Auth returns `{ error }` rather than rejecting, and `useFormSubmit`
 * classifies a *throw*, so an untranslated error reads as a success. A refusal
 * the form can fix is thrown as a field issue (`AuthFieldError`); a closed
 * account as its notice (`AccountClosedRefusal`); anything else is the band's,
 * carrying the status (`AuthRejected`) or its own words (`AccessRefused`).
 */

/**
 * Better Auth's client, loaded when a form first asks for it. Almost no
 * first page signs anyone in or out, and it is about 30 kB, so a dynamic
 * import keeps it out of the first load (`scripts/check-bundle.ts` holds
 * it there). A chunk that will not load rejects like the call itself, and
 * `classifyFailure` words both.
 */
async function loadAuthClient() {
  const loaded = await import("./auth-client");
  return loaded.authClient;
}

/**
 * The shape `useFormSubmit` lands on a field: `{ issues: [{ path,
 * message }] }`, read structurally. An `Error` so the throw is one.
 */
export class AuthFieldError extends Error {
  readonly issues: readonly { path: string[]; message: string }[];

  constructor(field: string, message: string) {
    super(message);
    this.name = "AuthFieldError";
    this.issues = [{ path: [field], message }];
  }
}

/**
 * Better Auth's error, as far as either form reads it. Structural, so the
 * client's own wider type is accepted without restating it.
 */
interface ClientError {
  readonly code?: string | undefined;
  readonly status: number;
}

/**
 * Au3: *"Unknown email reads the same sentence on Password — we don't
 * confirm which emails exist."* Better Auth answers both cases with this
 * one code, which is what makes that true without a branch here.
 */
const UNKNOWN_CREDENTIALS = "INVALID_EMAIL_OR_PASSWORD";

/**
 * The refusals a form lands on a field, by Better Auth's code; everything else
 * is the band's. A taken email is never one: Better Auth answers a registered
 * address exactly as a new one.
 */
type FieldRefusals = ReadonlyMap<
  string | undefined,
  { readonly field: string; readonly message: string }
>;

const SIGN_IN_REFUSALS: FieldRefusals = new Map([
  [
    UNKNOWN_CREDENTIALS,
    { field: "password", message: AUTH_COPY.wrongPassword },
  ],
]);

const BREACHED_REFUSAL: { readonly field: string; readonly message: string } = {
  field: "password",
  message: AUTH_COPY.passwordBreached,
};

/**
Sign-up and a reset set a new password, and refuse the same one.
*/
const NEW_PASSWORD_REFUSALS: FieldRefusals = new Map([
  [BREACHED_CODE, BREACHED_REFUSAL],
]);

/**
 * Sign-up's: a breached password, a missing date of birth, and the invite
 * code's refusals, each on its own field. A used code reads as an invalid one.
 */
const SIGN_UP_REFUSALS: FieldRefusals = new Map([
  [BREACHED_CODE, BREACHED_REFUSAL],
  [AGE_CODES.missing, { field: "birthDate", message: AGE_COPY.missing }],
  ...(["missing", "invalid"] as const).map(
    (refusal) =>
      [
        ACCESS_CODES[refusal],
        { field: "inviteCode", message: INVITE_COPY[refusal] },
      ] as const,
  ),
]);

/**
 * Better Auth's `{ error }` answer, thrown as the failure the form draws:
 * a known refusal on its field, anything else for the band.
 */
function throwIfRefused(
  error: ClientError | null | undefined,
  refusals: FieldRefusals,
): void {
  if (!error) return;
  const refusal = refusals.get(error.code);
  throw refusal === undefined
    ? new AuthRejected(error.status)
    : new AuthFieldError(refusal.field, refusal.message);
}

/**
When the server says the address may try again, in epoch seconds.
*/
const limitedBody = z.object({ until: z.number().lte(LAST_SECOND) });

/**
 * The typed address is past its sign-in tries: the band says when it may
 * try again, or to reset the password (owner, 2026-11-15). No Try again —
 * pressing it now is refused the same way. NOT LOGGED IN, the app's word
 * (R60·324), in the form's slot above Log in. A 429 without its time is
 * Better Auth's own limit, which the band words as before.
 */
function throwIfLimited(error: ClientError | null | undefined): void {
  if (error?.code !== signInLimitedCode()) return;
  const body = limitedBody.safeParse(error);
  if (!body.success) return;
  throw new AccessRefused({
    kicker: AUTH_KICKER,
    message: signInLimitedMessage(body.data.until),
    retry: false,
  });
}

interface SignInValues {
  email: string;
  password: string;
}

/**
 * The ban gate's refusal is drawn as a notice above the form. It does confirm
 * the password was right; the owner accepted that, because the account cannot
 * be used.
 */
export async function signIn(values: SignInValues): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.signIn.email(values);
  if (error?.code === ACCOUNT_CLOSED_CODE) throw new AccountClosedRefusal();
  throwIfLimited(error);
  throwIfRefused(error, SIGN_IN_REFUSALS);
  // A different runner may be signed in now: what the browser remembered
  // about the last one (`lib/browser/session-memo`) is not about them.
  forgetSession();
}

/**
 * What sign-up carries beside Better Auth's own body (ACC-5): the invite code,
 * the date of birth and the Turnstile token, as the headers its before-hook
 * reads.
 */
export interface Admission {
  readonly inviteCode?: string | undefined;
  readonly birthDate?: string | undefined;
  readonly turnstileToken: string | undefined;
}

function admissionHeaders({
  inviteCode = "",
  birthDate = "",
  turnstileToken = "",
}: Admission): Record<string, string> {
  return {
    [ACCESS_HEADERS.inviteCode]: inviteCode,
    [BIRTH_DATE_HEADER]: birthDate,
    [ACCESS_HEADERS.turnstileToken]: turnstileToken,
  };
}

/**
 * Better Auth's sign-up requires a `name`, and nothing here reads it: a
 * runner's name is their handle, on `user_profiles`. So it is sent empty, and
 * the server blanks whatever else arrives.
 */
export async function signUp(
  values: SignInValues & {
    inviteCode?: string | undefined;
    birthDate?: string | undefined;
  },
  turnstileToken: string | undefined,
): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.signUp.email(
    { email: values.email, password: values.password, name: "" },
    {
      headers: admissionHeaders({
        inviteCode: values.inviteCode,
        birthDate: values.birthDate,
        turnstileToken,
      }),
    },
  );
  if (error?.code === ACCESS_CODES.turnstile) throw turnstileRefused();
  if (error?.code === AGE_CODES.refused) throw ageRefused();
  if (error?.code === REGION_BLOCKED_CODE) throw regionRefused();
  throwIfRefused(error, SIGN_UP_REFUSALS);
}

/**
 * ACC-4's request. Better Auth answers an address with no account exactly
 * as it answers one with an account, so the form can say "check your
 * inbox" to both.
 */
export async function requestPasswordReset(
  values: Readonly<{ email: string }>,
): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.requestPasswordReset(values);
  throwIfRefused(error, new Map());
}

/**
 * The reset link's token was spent, replaced or has run out — the page's
 * "That link has expired" rather than the form's band.
 */
export class ResetLinkExpired extends Error {
  constructor() {
    super("reset link expired");
    this.name = "ResetLinkExpired";
  }
}

/**
Better Auth's answer to a spent, unknown or expired reset token.
*/
const INVALID_TOKEN = "INVALID_TOKEN";

export async function resetPassword(
  token: string,
  values: Readonly<{ password: string }>,
): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.resetPassword({
    newPassword: values.password,
    token,
  });
  if (error?.code === INVALID_TOKEN) throw new ResetLinkExpired();
  throwIfRefused(error, NEW_PASSWORD_REFUSALS);
}

/**
 * ACC-7's "Sign out everywhere": every session this account has, this one
 * included, so the runner lands signed out like any other sign-out.
 */
export async function signOutEverywhere(): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.revokeSessions();
  if (error) throw new AuthRejected(error.status);
  forgetSession();
}

/**
 * Signs out, as a promise that rejects — so the settings index's Sign out
 * can say "Still signed in" rather than announce a sign-out that did not
 * happen.
 */
export async function signOut(): Promise<void> {
  const authClient = await loadAuthClient();
  const { error } = await authClient.signOut();
  if (error) throw new AuthRejected(error.status);
  forgetSession();
}

/**
 * Asks Better Auth where Google's consent screen is, without going there:
 * `disableRedirect`, because an answer can arrive for an attempt the runner has
 * already cancelled, and a redirect fired inside the client would take them
 * anyway.
 *
 * A refusal comes back to `errorCallbackURL` with `?error=<code>`.
 */
export async function googleConsentUrl(
  callbackURL: string,
  errorCallbackURL: string,
  signUp?: Admission,
): Promise<string> {
  const authClient = await loadAuthClient();
  const result = await authClient.signIn.social(
    {
      provider: "google",
      callbackURL,
      errorCallbackURL,
      disableRedirect: true,
      // Only Au2 asks to make an account, which is what has the before-hook
      // check its headers before anyone is sent to Google.
      ...(signUp !== undefined && { requestSignUp: true }),
    },
    signUp === undefined ? {} : { headers: admissionHeaders(signUp) },
  );
  if (result.error) throw googleRefusal(result.error);
  // Optional in Better Auth's type because its id-token flow answers
  // without one; the redirect flow always has it, and an answer without it
  // is a failed attempt rather than a trip to nowhere.
  const { url } = result.data;
  if (url === undefined) throw new Error("no consent URL in Google's answer");
  return url;
}

/**
 * Why the Google attempt was refused, as its band says it: a known refusal in
 * its own words, anything else as its status.
 */
function googleRefusal(error: ClientError): Error {
  if (error.code === ACCESS_CODES.turnstile) return turnstileRefused();
  const refusal = googleRefusals().get(error.code);
  return refusal === undefined
    ? new AuthRejected(error.status)
    : new AccessRefused(refusal);
}
