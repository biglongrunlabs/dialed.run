import { useEffect, useState } from "react";
import type { JSX } from "react";

import { linksThisHourMessage } from "../../../../lib/contracts/email";
import { viewerClockLabel } from "../../../../lib/dates";
import type { ViewerZone } from "../../../../lib/dates";
import {
  ControlFailureBand,
  FailureBand,
  FormStatus,
  INK_PILL,
  PendingLabel,
  SECONDARY_PILL,
  inFlight,
  useControlAction,
  Spoken,
} from "../../../../ui";
import type { ResendAnswer } from "../verification";

/**
"Sent ✓" stays for a minute (round 26 #11, "SENT · FOR 60 S").
*/
export const SENT_FOR_MS = 60_000;

/**
Puts a sentence in the screen's status region.
*/
export type Announce = (status: string) => void;

const NOT_SENT = "Not sent";

/**
 * The rate-limit band, on the viewer's clock: the home zone signed in, the
 * device's signed out.
 */
export function limitedMessage(
  until: number,
  viewer: ViewerZone | undefined,
): string {
  return linksThisHourMessage(viewerClockLabel(until, viewer));
}

/**
 * The band when this visitor's own Resends are used up this hour,
 * whatever addresses they named (SA-M12; owner, 2026-11-16).
 */
export function visitorLimitedMessage(
  until: number,
  viewer: ViewerZone | undefined,
): string {
  return `Too many links from here this hour. You can send another at ${viewerClockLabel(until, viewer)}.`;
}

function refusalMessage(
  refusal: Exclude<ResendAnswer, { status: "sent" }>,
  viewer: ViewerZone | undefined,
): string {
  return refusal.status === "limited"
    ? limitedMessage(refusal.until, viewer)
    : visitorLimitedMessage(refusal.until, viewer);
}

/**
 * "Resend link" — Au4's, the "Confirm your email first" sheet's and the
 * nag band's (round 26 #11: "RESEND · THREE STATES · NEVER DISABLED").
 *
 * `[ Sending ]` while it goes; "Sent ✓ A new link is on its way. The old
 * one no longer works." for a minute; the §4a band `NOT SENT` when the
 * hour's links are used up, and the same band with the cause when the
 * send failed. Never disabled: a runner can always press it, and the
 * server says whether it went.
 *
 * It carries its own status region where the screen has no other (Au4, the
 * sheet). On a screen with one, the screen passes `announce` and this
 * mounts none: one region a screen (Accessibility Contract rule 08).
 *
 * **Three looks, one control** (round 29 #12): the text link in the band
 * (its own colour) and on Au4, and on the "Confirm your email first" sheet the ink pill,
 * because there it is the sheet's act (R58·270); focus still lands on Not
 * now, the way out. All run the same three states.
 */
export function ResendLink({
  email,
  resend,
  viewer,
  look = "link",
  announce,
}: Readonly<{
  email: string;
  /**
   * The signed-in runner's clock, or `undefined` for a signed-out visitor.
   */
  viewer: ViewerZone | undefined;
  resend: (input: { data: { email: string } }) => Promise<ResendAnswer>;
  look?: keyof typeof RESEND_LOOK | undefined;
  /**
  Says the link's status in the screen's own region, instead of one here.
  */
  announce?: Announce | undefined;
}>): JSX.Element {
  const [isSent, setIsSent] = useState(false);
  const [refusal, setRefusal] = useState<
    Exclude<ResendAnswer, { status: "sent" }> | undefined
  >();
  const control = useControlAction<[]>({
    action: async () => {
      setIsSent(false);
      setRefusal(undefined);
      const result = await resend({ data: { email } });
      if (result.status === "sent") setIsSent(true);
      else setRefusal(result);
    },
    kicker: NOT_SENT,
  });

  useEffect(() => {
    if (!isSent) return;
    const timer = globalThis.setTimeout(() => {
      setIsSent(false);
    }, SENT_FOR_MS);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [isSent]);

  const limited =
    refusal === undefined ? undefined : refusalMessage(refusal, viewer);
  const status = statusOf(control.status, isSent, limited);
  useEffect(() => {
    announce?.(status);
  }, [announce, status]);

  return (
    <div data-part="resend" className="flex flex-col items-start gap-3">
      {announce === undefined ? <FormStatus>{status}</FormStatus> : undefined}
      <button
        type="button"
        {...inFlight(control.pending)}
        onClick={() => {
          void control.run();
        }}
        className={`target ${RESEND_LOOK[look]}`}
      >
        <PendingLabel
          label="Resend link"
          pendingLabel="Sending"
          pending={control.pending}
        />
      </button>
      {isSent ? (
        <p data-state="sent" className="m-0 text-body">
          <span className="font-semibold">
            <Spoken shown="Sent ✓" said="Sent." />
          </span>{" "}
          {SENT_SENTENCE}
        </p>
      ) : undefined}
      {/* No Try again: pressing again inside the limit is refused again
      (R60·60a). The sentence names when the next link can go. */}
      {limited === undefined ? undefined : (
        <FailureBand kicker={NOT_SENT} message={limited} />
      )}
      <ControlFailureBand
        failure={control.failure}
        onRetry={control.retry}
        retryRef={control.retryRef}
      />
    </div>
  );
}

/**
 * Each look's 44 target is written at the element, where rule 03 reads it. The
 * pill is ink because Resend is the sheet's primary, over Not now's hairline.
 */
export const RESEND_LINK =
  "cursor-pointer border-none bg-transparent p-0 text-body font-semibold text-ink underline underline-offset-4";
export const RESEND_PILL = INK_PILL;
export const RESEND_BAND_LINK =
  "cursor-pointer border-none bg-transparent p-0 font-semibold text-cold-text underline underline-offset-4";

const RESEND_LOOK = {
  link: RESEND_LINK,
  band: RESEND_BAND_LINK,
  pill: RESEND_PILL,
} as const;

/**
 * The sheet's other answer, Not now: beside Resend's pill so the pair is read
 * where it is written.
 */
export function PillButton({
  label,
  onClick,
  buttonRef,
}: Readonly<{
  label: string;
  onClick: () => void;
  buttonRef: (node: HTMLButtonElement | null) => void;
}>): JSX.Element {
  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={onClick}
      className={`target ${SECONDARY_PILL}`}
    >
      {label}
    </button>
  );
}

const SENT_SENTENCE = "A new link is on its way. The old one no longer works.";

function statusOf(
  failed: string,
  isSent: boolean,
  limited: string | undefined,
): string {
  if (limited !== undefined) return `${NOT_SENT}. ${limited}`;
  if (isSent) return `Sent. ${SENT_SENTENCE}`;
  return failed;
}
