import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { JSX, ReactNode } from "react";

import {
  FailureBand,
  FormStatus,
  INK_PILL,
  Mono,
  SubmitButton,
  type FormShell,
  useFormSubmit,
} from "../../../../ui";
import { SignedOutPanel } from "../../../../ui/SignedOutPanel";
import { writeCarriedEmail } from "../../../../lib/browser/carried-email";
import { confirmLinkForm } from "../../inputs";
import type { Landing } from "../verification";

type AskLanding = Extract<Landing, { state: "ask" }>;
type EndLanding = Exclude<Landing, { state: "ask" }>;

/**
 * What each landing says. "Email confirmed" is chosen by the session, not the
 * link: sign-up signs nobody in, so a runner who follows the link before logging
 * in is offered log-in, then the feed. It does not say earlier runs are now
 * posted: an unconfirmed runner's entries saved private (D-50).
 */
interface LandingCopy {
  readonly kicker: string;
  readonly tone: "done" | "expired";
  readonly heading: string;
  readonly body: string;
  readonly action:
    "feed" | "home" | "log-in" | "log-in-to-change" | "log-in-to-feed";
  /**
  The address log-in's field is filled with: only "Email confirmed"'s,
  signed out (Design 381).
  */
  readonly fill?: string;
}

export function landingCopy(
  landing: EndLanding,
  isSignedIn: boolean,
): LandingCopy {
  switch (landing.state) {
    case "confirmed": {
      return landing.purpose === "verify"
        ? {
            kicker: "Confirmed",
            tone: "done",
            heading: "Email confirmed",
            ...(isSignedIn
              ? {
                  body: "New runs follow your sharing setting. Runs you've already logged stay private until you share them.",
                  action: "feed",
                }
              : {
                  body: "Your address is confirmed. Log in and your runs can go on the feed.",
                  action: "log-in-to-feed",
                  fill: landing.email,
                }),
          }
        : {
            kicker: "Confirmed",
            tone: "done",
            heading: "Email changed",
            body: `Your account's email is now ${landing.email}.`,
            action: "home",
          };
    }
    case "used": {
      return {
        kicker: "Already confirmed",
        tone: "done",
        heading: "Your email is confirmed",
        body: "That link was already used, and the address is confirmed. Nothing to do.",
        action: "home",
      };
    }
    case "expired": {
      return {
        kicker: "Link expired",
        tone: "expired",
        heading: "That link has expired",
        body: "Links expire after 24 hours, and a newer one replaces the old. Log in to ask for another.",
        action: landing.purpose === "change" ? "log-in-to-change" : "log-in",
      };
    }
  }
}

const TONE_CLASS: Readonly<Record<LandingCopy["tone"], string>> = {
  done: "text-dialed-text",
  expired: "text-cold-text",
};

const ACTION_CLASS = `target ${INK_PILL} no-underline`;

function LandingAction({
  action,
  fill,
}: Readonly<{
  action: LandingCopy["action"];
  fill: string | undefined;
}>): JSX.Element {
  switch (action) {
    case "feed": {
      return (
        <Link to="/feed" className={ACTION_CLASS}>
          Open the feed
        </Link>
      );
    }
    case "home": {
      return (
        <Link to="/" className={ACTION_CLASS}>
          Open dialed.run
        </Link>
      );
    }
    case "log-in": {
      // Back to Au4 once signed in, where the fresh link is one press.
      return (
        <Link
          to="/auth/login"
          search={{ redirect: "/account/check-email" }}
          className={ACTION_CLASS}
        >
          Log in to resend
        </Link>
      );
    }
    case "log-in-to-change": {
      // The change is asked for again where it was: Au4 would write to the
      // old address (#2287).
      return (
        <Link
          to="/auth/login"
          search={{ redirect: "/account/email" }}
          className={ACTION_CLASS}
        >
          Log in to resend
        </Link>
      );
    }
    case "log-in-to-feed": {
      // The address goes beside the URL, never in it
      // (`lib/browser/carried-email`); `prefill` tells log-in to look.
      return (
        <Link
          to="/auth/login"
          search={{ redirect: "/feed", prefill: true }}
          className={ACTION_CLASS}
          onClick={() => {
            writeCarriedEmail(fill);
          }}
        >
          Log in
        </Link>
      );
    }
  }
}

/**
The question a link asks before it does anything. The words are the owner's.
*/
export interface AskCopy {
  readonly kicker?: string;
  readonly heading: string;
  readonly body: string;
  readonly label: string;
  readonly pendingLabel: string;
  readonly failureKicker: string;
}

export function askCopy(landing: AskLanding): AskCopy {
  return landing.purpose === "verify"
    ? {
        kicker: "Confirm",
        heading: "Confirm your email",
        body: `This confirms ${landing.email} for your dialed.run account.`,
        label: "Confirm email",
        pendingLabel: "Confirming",
        failureKicker: "Not confirmed",
      }
    : {
        kicker: "Change email",
        heading: "Use this address?",
        body: `Your account's email changes to ${landing.email}. You'll log in with it from now on.`,
        label: "Use this address",
        pendingLabel: "Changing",
        failureKicker: "Not changed",
      };
}

/**
 * The ask, for any link that asks first: the kicker is optional (the
 * Desk's deletion link has none).
 */
export function AskPanel({
  copy,
  form,
  submit,
}: Readonly<{
  copy: AskCopy;
  form: FormShell;
  submit: () => void;
}>): JSX.Element {
  return (
    <SignedOutPanel
      heading={copy.heading}
      notice={
        copy.kicker === undefined ? undefined : (
          <Mono step="xs" className="text-quiet">
            {copy.kicker}
          </Mono>
        )
      }
    >
      <form
        method="post"
        ref={form.formRef}
        noValidate
        data-part="landing"
        data-state="ask"
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <FormStatus>{form.status}</FormStatus>
        <p className="m-0 text-lead">{copy.body}</p>
        {/* R60·324: the button is the retry, so the band under it offers
            none, and a failure puts focus back on it. */}
        <SubmitButton
          label={copy.label}
          pendingLabel={copy.pendingLabel}
          pending={form.pending}
          tone="ink"
          ref={form.retryRef}
        />
        {form.failure === undefined ? undefined : (
          <FailureBand
            kicker={copy.failureKicker}
            message="That didn't go through."
          />
        )}
      </form>
    </SignedOutPanel>
  );
}

/**
 * A landing's end, for the confirm links and the Desk's deletion link. `said`
 * is the status region's: the heading when the button led here, since the
 * question is gone; nothing when the page opened onto it.
 */
export function LandingEnd({
  kicker,
  toneClass,
  heading,
  body,
  state,
  said,
  children,
}: Readonly<{
  kicker: string;
  toneClass: string;
  heading: string;
  body: string;
  state: string;
  said: string;
  children?: ReactNode;
}>): JSX.Element {
  return (
    <SignedOutPanel
      heading={heading}
      notice={
        <Mono step="xs" className={toneClass}>
          {kicker}
        </Mono>
      }
    >
      <div
        data-part="landing"
        data-state={state}
        className="flex flex-col gap-6"
      >
        <FormStatus>{said}</FormStatus>
        <p className="m-0 text-lead">{body}</p>
        {children}
      </div>
    </SignedOutPanel>
  );
}

function EndPanel({
  landing,
  pressed,
  isSignedIn,
}: Readonly<{
  landing: EndLanding;
  pressed: boolean;
  isSignedIn: boolean;
}>): JSX.Element {
  const copy = landingCopy(landing, isSignedIn);
  return (
    <LandingEnd
      kicker={copy.kicker}
      toneClass={TONE_CLASS[copy.tone]}
      heading={copy.heading}
      body={copy.body}
      state={landing.state}
      said={pressed ? `${copy.heading}.` : ""}
    >
      <LandingAction action={copy.action} fill={copy.fill} />
    </LandingEnd>
  );
}

/**
 * The state every link landing keeps: the landing on show, and the one
 * button that spends the link through `confirm`, a POST, whose answer
 * replaces it. `pressed` is true once the button led here.
 */
export function useConfirmLink<L>(
  landing: L,
  confirm: () => Promise<L>,
): { current: L; form: FormShell; submit: () => void; pressed: boolean } {
  const [current, setCurrent] = useState(landing);
  const form = useFormSubmit({
    schema: confirmLinkForm,
    action: () => confirm(),
    onSuccess: setCurrent,
    // The landing it answers with says what happened (`EndPanel`): a link
    // spent in another tab meanwhile is not "confirmed".
    successMessage: "",
  });
  return {
    current,
    form,
    submit: () => {
      void form.submit({});
    },
    pressed: current !== landing,
  };
}

/**
 * Where a confirm or change link lands: opening it only asks, and the button
 * spends it. `isSignedIn` is the session's answer, never the link's.
 */
export function LinkLanding({
  landing,
  confirm,
  isSignedIn,
}: Readonly<{
  landing: Landing;
  confirm: () => Promise<Landing>;
  isSignedIn: boolean;
}>): JSX.Element {
  const { current, form, submit, pressed } = useConfirmLink(landing, confirm);
  return current.state === "ask" ? (
    <AskPanel copy={askCopy(current)} form={form} submit={submit} />
  ) : (
    <EndPanel landing={current} pressed={pressed} isSignedIn={isSignedIn} />
  );
}
