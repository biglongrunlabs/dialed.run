/**
 * "Continue with Google", shared by the log-in and create-account pages,
 * and by Delete account's sign-in again.
 * Like client.ts, deliberately NOT exported from index.ts — route
 * components import this file directly.
 */
import { useRef, useState } from "react";
import type { JSX } from "react";

import { ACCOUNT_CLOSED_CODE } from "../../../lib/contracts/access";
import { PendingLabel, inFlight, useControlAction } from "../../../ui";
import type { ControlAction } from "../../../ui";
import {
  AUTH_COPY,
  AUTH_KICKER,
  AccessRefused,
  googleRefusals,
  NOT_CREATED,
  reauthBand,
  type AuthBand,
} from "../auth-copy";
import { GoogleBand } from "../google-band";
import { googleConsentUrl, type Admission } from "../credentials";
import { didGoogleFail } from "../sign-in-search";

/**
 * The Google attempt: `useControlAction`'s state, plus a way to abandon it.
 */
export interface GoogleSignIn extends ControlAction<[]> {
  /**
   * The band to draw. A refusal with `retry: false` (round 28 #9) offers
   * no Try again; any other band, Au6's failure included, does.
   */
  failure: AuthBand | undefined;
  /**
   * Google's round trip came back refused by the ban gate
   * (`?error=ACCOUNT_CLOSED`, task 128 · SAF-4). Not a band under this
   * button: design-deltas item 23's notice, which the page draws above
   * the form.
   */
  closed: boolean;
  /**
   * Submitting the form cancels the Google attempt: its answer is dropped, so
   * the runner is not carried off mid-submit, and a returned refusal is
   * cleared.
   */
  cancel: () => void;
}

/**
Every other failure of the attempt: Au6's sentence.
*/
const FAILED: AuthBand = {
  kicker: AUTH_KICKER,
  message: AUTH_COPY.google,
};

/**
 * The band for a failure Google's round trip brought back, rather than one
 * this page saw happen. Same kicker, same sentence — the runner cannot
 * tell the two apart and should not have to — except for round 28 #9's
 * refusals (`googleRefusals()`): an address with no account, told where
 * accounts are made; and, from Au2, a new Google account with no code (or
 * one spent while the runner was at Google).
 */
function returnedFailure(
  error: string | undefined,
  isSignUp: boolean,
): AuthBand {
  return onThePage(googleRefusals().get(error) ?? FAILED, isSignUp);
}

/**
 * A band that opens "Not logged in" on Au1 (Au6's fault, Google busy, a
 * password account R60·324, an address with no account round 28 #9) opens
 * NOT CREATED on Au2, where the press was to make an account, as every
 * refusal band there does, a fault included (Round 71 · 421; owner,
 * 2026-12-09). A refusal with words of its own keeps them. Built field by
 * field, not spread: a refusal the way in threw is an `Error`, whose
 * message a spread does not copy.
 */
function onThePage(band: AuthBand, isSignUp: boolean): AuthBand {
  return isSignUp && band.kicker === AUTH_KICKER
    ? { kicker: NOT_CREATED, message: band.message, retry: band.retry }
    : band;
}

/**
 * The Google attempt, through the control-failure pattern. `leave` is the
 * route's to supply, so a test can observe the departure without its own
 * document being navigated away.
 *
 * **Two ways to fail.** Asking for the consent URL can fail here, in the page.
 * Or the runner comes back from Google refused, and the failure arrives as
 * `returnedError` on a fresh page load. That shows a band too, unless it is the
 * runner's own cancel (`didGoogleFail`) or a closed account, which is the
 * page's notice (`closed`).
 */
export function useGoogleSignIn({
  callbackURL,
  errorCallbackURL,
  returnedError,
  leave,
  admission,
}: Readonly<{
  /**
  Where Google's success lands: the carried way back or log-in, which sends the runner on (`googleReturn`), or Delete account's own page.
  */
  callbackURL: string;
  /**
  Where a refusal comes back to: this page, with its own search.
  */
  errorCallbackURL: string;
  /**
  The `error` the refusal came back with, if this load is one.
  */
  returnedError: string | undefined;
  leave: (url: string) => void;
  /**
   * Au2's: the code, the date of birth and the Turnstile token, read at the
   * press. Present, the attempt asks to make an account (ACC-5); absent, it
   * only signs in.
   */
  admission?: (() => Admission) | undefined;
}>): GoogleSignIn {
  // Abandons the attempt in flight: settling this ends its wait for Google at
  // once, so `useControlAction`'s one-at-a-time lock comes off. The abandoned
  // answer loses the race and is never read.
  const abandon = useRef<(() => void) | undefined>(undefined);
  const [showsReturned, setShowsReturned] = useState(() =>
    didGoogleFail(returnedError),
  );
  // What the way in said, when it refused the attempt: its own words in
  // the band, rather than Au6's "Google didn't answer".
  const [refusal, setRefusal] = useState<AuthBand>();
  const control = useControlAction<[]>({
    kicker: AUTH_KICKER,
    action: async () => {
      const abandoned = new Promise<undefined>((resolve) => {
        abandon.current = () => {
          resolve(undefined);
        };
      });
      setShowsReturned(false);
      setRefusal(undefined);
      try {
        const url = await Promise.race([
          googleConsentUrl(callbackURL, errorCallbackURL, admission?.()),
          abandoned,
        ]);
        if (url !== undefined) leave(url);
      } catch (error: unknown) {
        if (error instanceof AccessRefused) setRefusal(error);
        throw error;
      }
    },
  });
  const isSignUp = admission !== undefined;
  const failed =
    control.failure === undefined
      ? undefined
      : onThePage(refusal ?? FAILED, isSignUp);
  // A closed account's return is the page's notice, not this button's band.
  const isClosed = showsReturned && returnedError === ACCOUNT_CLOSED_CODE;
  const failure =
    failed ??
    (showsReturned && !isClosed
      ? returnedFailure(returnedError, isSignUp)
      : undefined);

  return {
    ...control,
    failure,
    closed: isClosed,
    // Always a fresh attempt: Google's takes no arguments, so repeating
    // the failed one and starting anew are the same call — and a failure
    // Google's round trip brought back has no attempt of this page's to
    // repeat at all.
    retry: () => {
      void control.run();
    },
    cancel: () => {
      abandon.current?.();
      // What Google's last round trip brought back is old news once the
      // runner submits the form: a closed account's notice beside the
      // form's own Au4 band would be two answers to one press.
      setShowsReturned(false);
    },
  };
}

/**
 * Google's attempt on Delete account's sign-in again (ACC-9): the same
 * attempt as log-in's, for a runner already logged in, so its band says
 * NOT CONFIRMED and offers no email form (`reauthBand`).
 */
export function useGoogleReauth(
  options: Parameters<typeof useGoogleSignIn>[0],
): GoogleSignIn {
  const google = useGoogleSignIn(options);
  return {
    ...google,
    failure:
      google.failure === undefined ? undefined : reauthBand(google.failure),
  };
}

/**
 * Google's official "G", unaltered (`public/brand/google-g.png`): **a
 * sanctioned one-off brand exception**. Google's branding guidelines forbid a
 * self-made, monochrome or recoloured mark. It lives on this one button,
 * outside the icon manifest and T1, and nothing else may borrow it.
 *
 * Decoration: the button's words are its name.
 */
function GoogleMark(): JSX.Element {
  return (
    <img
      src="/brand/google-g.png"
      alt=""
      width={20}
      height={20}
      className="block size-5 shrink-0"
    />
  );
}

/**
 * The button follows Google's own light and dark specs (D-49). **These colours
 * are Google's, not T1's**: this constant is the one place exempt from the
 * palette check, and nothing else may borrow them. The label is Archivo, not
 * Google's font, because the stack has three families by rule.
 *
 * Every band Google owns sits directly under this button (`GoogleBand`), never
 * above Log in: a band belongs to the control that failed.
 */
/**
 * A constant, so a test can read the colours.
 */
export const GOOGLE_BUTTON_CLASS =
  "target flex h-12 w-full cursor-pointer items-center justify-center rounded-pill border border-[#747775] bg-[#FFFFFF] px-6 text-body font-semibold text-[#1F1F1F] dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3]";

export function GoogleButton({
  google,
}: Readonly<{ google: GoogleSignIn }>): JSX.Element {
  const { failure } = google;
  return (
    <>
      <button
        type="button"
        data-part="google-button"
        data-state={google.pending ? "pending" : undefined}
        {...inFlight(google.pending)}
        onClick={() => {
          void google.run();
        }}
        className={GOOGLE_BUTTON_CLASS}
      >
        <PendingLabel
          label={
            <span className="flex items-center gap-3">
              <GoogleMark />
              Continue with Google
            </span>
          }
          pendingLabel="Opening Google"
          pending={google.pending}
        />
      </button>
      {failure === undefined ? undefined : (
        <GoogleBand
          band={failure}
          onRetry={google.retry}
          retryRef={google.retryRef}
        />
      )}
    </>
  );
}
