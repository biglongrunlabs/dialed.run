import {
  ADDRESS_CLOSED_CODE,
  addressClosedCopy,
  ACCESS_CODES,
  INVITE_COPY,
  REGION_BLOCKED_CODE,
  regionBlockedCopy,
  TURNSTILE_REFUSED_LINE,
} from "../../lib/contracts/access";
import { AGE_CODES, AGE_COPY } from "../../lib/contracts/age";
import type { ControlFailure, FormFailure } from "../../ui";

/**
 * The auth forms' words for what only the server knows; what a form can check
 * before the round trip is the schema's to say. One table, so the page and
 * its tests read the same string.
 */
export const AUTH_COPY = {
  /**
   * Au3. *"One message, never 'email or password is wrong' split across
   * two fields"* — and an unknown email reads the same sentence on
   * Password, so the form never confirms which emails have accounts.
   */
  wrongPassword: "That password doesn't match this email.",
  /**
   * The breach screen's refusal, on Password (NIST SP 800-63B §3.1.1.2).
   * Placeholder copy until design words it (design-deltas).
   */
  passwordBreached:
    "That password has turned up in a data breach. Pick another.",
  /**
  Au4, a server fault.
  */
  server: "We had a problem on our end. Try again in a moment.",
  /**
  Au4: *"Rate limit is a form failure too … no countdown."*
  */
  rateLimited: "Too many tries. Wait a minute, then try again.",
  /**
  Au4: the connection line, the Form Contract's own.
  */
  network: "Your connection dropped.",
  /**
  Au6, the band that belongs to the Google button.
  */
  google: "Google didn't answer. Try again, or use your email.",
  /**
   * Google from the log-in page, for an address with no account: Better
   * Auth refuses to make one there (`disableImplicitSignUp`), because an
   * account is made on Au2, with a code (round 28 #9, confirmed).
   */
  googleNoAccount: "No account uses that Google address. Create one first.",
  /**
   * Google for an address whose account was made with a password and has
   * no Google login: Better Auth links nothing implicitly (`createAuth`),
   * so the way in is the password, or Forgot it? (owner, 2026-11-15).
   */
  googleNotLinked:
    "That address already has an account. Log in with your password, or reset it.",
  /**
  Round 28 #9: Google on Au2 with the code field empty.
  */
  googleNoCode: "Enter your invite code above, then continue with Google.",
  /**
   * Design 134: Google on Au2 with the date of birth empty, for an address
   * with no account. Placeholder copy, `googleNoCode`'s shape (design
   * deltas).
   */
  googleNoBirthDate:
    "Enter your date of birth above, then continue with Google.",
  /**
   * Google on either page once the hour's Google sign-ins are all taken
   * (`GOOGLE_STARTS_PER_HOUR`; owner, 2026-11-21).
   */
  googleBusy:
    "Lots of people are logging in with Google right now. Try again in a few minutes, or use your email.",
} as const;

/**
 * A Turnstile refusal's kicker: nothing reached the server's decision, so
 * "Not signed in" would be the wrong fact.
 */
export const NOT_SENT = "Not sent";

/**
 * Round 28 #9's kicker for Google's refusals on Au2, where the account was
 * not made. On Au1 the runner was not logged in: `AUTH_KICKER`.
 */
export const NOT_CREATED = "Not created";

/**
Au1's opener in place of "Nothing saved": a log-in saves nothing.
*/
export const AUTH_KICKER = "Not logged in";

/**
 * A band about the way in. `retry` is false for a refusal that pressing again
 * cannot fix, so its band carries no Try again.
 *
 * **No band names a page to go to**: the page already shows that link under
 * the band or at its foot.
 */
export interface AuthBand extends ControlFailure {
  readonly retry?: false | undefined;
}

/**
 * A refusal the way in made (ACC-5) that belongs in a band rather than on a
 * field, from a form or from the Google button.
 */
export class AccessRefused extends Error implements AuthBand {
  readonly kicker: string;
  readonly retry: false | undefined;

  constructor(band: AuthBand) {
    super(band.message);
    this.name = "AccessRefused";
    this.kicker = band.kicker;
    this.retry = band.retry;
  }
}

/**
 * Better Auth's answer when Google would have made an account from the
 * log-in page, which only Au2 may do (ACC-5).
 */
export const SIGNUP_DISABLED = "signup_disabled";

/**
 * Better Auth's answer when Google names an address whose account Google
 * is not a login of.
 */
export const GOOGLE_NOT_LINKED = "account_not_linked";

/**
 * The answer when the hour's Google sign-ins are all taken: no sign-in is
 * started, and nothing is written for it.
 */
export const GOOGLE_BUSY = "google_busy";

/**
 * Design 134: under 18, on the form and on Google alike. A band, not the
 * field's line — no date typed into the field fixes it — and no Try again.
 */
const AGE_REFUSED_BAND: AuthBand = {
  kicker: NOT_CREATED,
  message: AGE_COPY.refused,
  retry: false,
};

export function ageRefused(): AccessRefused {
  return new AccessRefused(AGE_REFUSED_BAND);
}

/**
 * A blocked state's refusal (owner, 2026-10-18; design-deltas item 69): a
 * band on the form and on Google alike, and no Try again — nothing typed
 * or pressed here fixes where the request came from.
 */
function regionBlockedBand(): AuthBand {
  return { kicker: NOT_CREATED, message: regionBlockedCopy(), retry: false };
}

export function regionRefused(): AccessRefused {
  return new AccessRefused(regionBlockedBand());
}

/**
 * Google's refusals, by the code that names them, as round 28 #9 draws
 * them in a band under the button: no code ("enter it above"), a refused
 * code (the field's sentence; the page's own "No code? Request access"
 * sits under it), and Au1's address with no account (its foot's "New
 * here? Create an account" is the way). None offers Try again.
 */
export function googleRefusals(): ReadonlyMap<string | undefined, AuthBand> {
  return new Map([
    [
      ACCESS_CODES.missing,
      { kicker: NOT_CREATED, message: AUTH_COPY.googleNoCode, retry: false },
    ],
    [
      ACCESS_CODES.invalid,
      {
        kicker: NOT_CREATED,
        message: INVITE_COPY.invalid,
        retry: false,
      },
    ],
    [
      AGE_CODES.missing,
      {
        kicker: NOT_CREATED,
        message: AUTH_COPY.googleNoBirthDate,
        retry: false,
      },
    ],
    [AGE_CODES.refused, AGE_REFUSED_BAND],
    [REGION_BLOCKED_CODE, regionBlockedBand()],
    [
      ADDRESS_CLOSED_CODE,
      {
        kicker: NOT_CREATED,
        message: addressClosedCopy(),
        retry: false,
      },
    ],
    [
      SIGNUP_DISABLED,
      {
        kicker: AUTH_KICKER,
        message: AUTH_COPY.googleNoAccount,
        retry: false,
      },
    ],
    [
      GOOGLE_NOT_LINKED,
      {
        kicker: AUTH_KICKER,
        message: AUTH_COPY.googleNotLinked,
        retry: false,
      },
    ],
    [
      GOOGLE_BUSY,
      { kicker: AUTH_KICKER, message: AUTH_COPY.googleBusy, retry: false },
    ],
  ]);
}

/**
 * Google's band on Delete account's sign-in again (ACC-9; the owner's
 * wording, 2026-12-24): the runner is logged in already, so it opens NOT
 * CONFIRMED, and the sheet has no email form, so neither Au6's fault nor
 * the hour's cap offers one. Read by their sentences, since the attempt
 * keeps no code; any other refusal keeps its own words.
 */
export function reauthBand(band: AuthBand): AuthBand {
  const kicker = "Not confirmed";
  if (band.message === AUTH_COPY.googleBusy) {
    return {
      kicker,
      message:
        "Lots of people are using Google sign-in right now. Try again in a few minutes.",
      retry: false,
    };
  }
  return band.message === AUTH_COPY.google
    ? { kicker, message: "Google didn't answer. Try again." }
    : band;
}

/**
Turnstile's refusal, as a band says it.
*/
export function turnstileRefused(): AccessRefused {
  return new AccessRefused({
    kicker: NOT_SENT,
    message: TURNSTILE_REFUSED_LINE,
  });
}

/**
 * A refusal the band words by its status: none of `useFormSubmit`'s failure
 * kinds is a rate limit, and Au4 tells one from a fault.
 */
export class AuthRejected extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`auth rejected with status ${String(status)}`);
    this.name = "AuthRejected";
    this.status = status;
  }
}

/**
 * The ban gate refused the sign-in (task 128 · SAF-4): the credentials
 * were right and the account is closed. Not a failure the form's band
 * says — there is nothing to try again — but design-deltas item 23's
 * notice, drawn above the form (`AuthPage`'s `closed`).
 */
export class AccountClosedRefusal extends Error {
  constructor() {
    super("account closed");
    this.name = "AccountClosedRefusal";
  }
}

export function isAccountClosed(
  failure: FormFailure | undefined,
  cause: unknown,
): boolean {
  return failure !== undefined && cause instanceof AccountClosedRefusal;
}

/**
 * The band for a failed submit, or nothing. A closed account has none: its
 * notice sits above the form instead. A fault opens with the page's
 * `kicker`; a refusal of the way in keeps its own.
 */
export function authFailure(
  failure: FormFailure | undefined,
  cause: unknown,
  kicker: string,
): AuthBand | undefined {
  if (failure === undefined || cause instanceof AccountClosedRefusal)
    return undefined;
  if (cause instanceof AccessRefused) return cause;
  return { kicker, message: authFailureMessage(failure, cause) };
}

function authFailureMessage(failure: FormFailure, cause: unknown): string {
  if (failure.kind === "network") return AUTH_COPY.network;
  return cause instanceof AuthRejected && cause.status === 429
    ? AUTH_COPY.rateLimited
    : AUTH_COPY.server;
}

/**
The Form Contract's opener, as `useFormSubmit` announces it.
*/
const CONTRACT_OPENER = "Nothing saved.";

/**
 * The screen's one status sentence, with the page's opener in place of the
 * Form Contract's "Nothing saved." A band is said in its own words, and
 * Google's band speaks through the same region.
 *
 * The form's band speaks only while the form's sentence does: that goes on
 * the runner's first input after the failure (R-179), and the band, which
 * stays drawn, must not keep saying it.
 */
export function authStatus({
  status,
  band,
  google,
  kicker,
}: Readonly<{
  status: string;
  band: ControlFailure | undefined;
  google: ControlFailure | undefined;
  /**
  The page's opener: `AUTH_KICKER` on Au1, `NOT_CREATED` on Au2.
  */
  kicker: string;
}>): string {
  const said = (status === "" ? undefined : band) ?? google;
  if (said !== undefined) return bandSaid(said);
  return status.startsWith(CONTRACT_OPENER)
    ? `${kicker}.${status.slice(CONTRACT_OPENER.length)}`
    : status;
}

/**
 * A band's words as the status region says them: the kicker, then the
 * message. A band is heard through the region while the region says this
 * (#1123), so its drawn words are hidden then (`FailureBand`'s `isHeard`).
 */
export function bandSaid(band: ControlFailure): string {
  return `${band.kicker}. ${band.message}`;
}
