import { useState } from "react";
import type { JSX } from "react";

import { linksThisHourMessage } from "../../../../lib/contracts/email";
import { viewerClockLabel } from "../../../../lib/dates";
import type { ViewerZone } from "../../../../lib/dates";
import {
  ControlFailureBand,
  FailureBand,
  FormStatus,
  PendingLabel,
  SECONDARY_PILL,
  inFlight,
  useControlAction,
} from "../../../../ui";
import type { TokenLinkSent } from "../link";
import { CREATE_WORDS } from "./CreateTokenSheet";

/**
The button, and what a press says once a link is sent or found live.
*/
export const LINK_WORDS = {
  button: "Email me a link",
  sent: "Check your email. The link works once, within the hour.",
} as const;

/**
The ask, naming the address the link goes to.
*/
export function linkAsk(address: string): string {
  return `Accounts that log in with Google confirm by email. We’ll send a link to ${address}. It works once, within the hour.`;
}

/**
The kicker a refused or failed send wears: the link is the thing not sent.
*/
const NOT_SENT = "Not sent";

/**
 * The press: send, then keep what it answered. An account that has a
 * password since the page loaded reads the page again, which offers
 * Create with the password.
 */
function useSendLink(
  send: () => Promise<TokenLinkSent>,
  onHasPassword: () => Promise<void>,
) {
  const [answer, setAnswer] = useState<
    Exclude<TokenLinkSent, { status: "has-password" }> | undefined
  >();
  const control = useControlAction<[]>({
    action: async () => {
      setAnswer(undefined);
      const result = await send();
      if (result.status === "has-password") await onHasPassword();
      else setAnswer(result);
    },
    kicker: NOT_SENT,
  });
  return { answer, control };
}

/**
 * In place of Create, for an account with no password: the ask and "Email me
 * a link". A link already live reads the same as one just sent.
 */
export function TokenLinkAsk({
  address,
  isRunOut,
  viewer,
  send,
  onHasPassword,
}: Readonly<{
  address: string;
  /**
  The page was opened with a link that cannot make a token.
  */
  isRunOut: boolean;
  viewer: ViewerZone;
  send: () => Promise<TokenLinkSent>;
  onHasPassword: () => Promise<void>;
}>): JSX.Element {
  const { answer, control } = useSendLink(send, onHasPassword);
  const isSent = answer !== undefined && answer.status !== "limited";
  return (
    <div data-part="token-link" className="flex flex-col items-start gap-3">
      <FormStatus>{isSent ? LINK_WORDS.sent : control.status}</FormStatus>
      {isRunOut ? (
        <p className="m-0 text-small text-cold-text">
          {CREATE_WORDS.linkRunOut}
        </p>
      ) : undefined}
      {isSent ? (
        <p data-state="sent" className="m-0 text-small text-ink">
          {LINK_WORDS.sent}
        </p>
      ) : (
        <>
          <p className="m-0 text-small text-muted">{linkAsk(address)}</p>
          <button
            type="button"
            {...inFlight(control.pending)}
            onClick={() => {
              void control.run();
            }}
            className={`target self-start px-5 ${SECONDARY_PILL}`}
          >
            <PendingLabel
              label={LINK_WORDS.button}
              pendingLabel="Sending"
              pending={control.pending}
            />
          </button>
        </>
      )}
      {answer?.status === "limited" ? (
        <FailureBand
          kicker={NOT_SENT}
          message={linksThisHourMessage(viewerClockLabel(answer.until, viewer))}
        />
      ) : undefined}
      <ControlFailureBand
        failure={control.failure}
        onRetry={control.retry}
        retryRef={control.retryRef}
      />
    </div>
  );
}
