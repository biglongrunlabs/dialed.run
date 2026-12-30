import type { JSX, ReactNode } from "react";
import { useState } from "react";

import {
  ControlFailureBand,
  FormStatus,
  inFlight,
  INK_PILL,
  Mono,
  PendingLabel,
  SECONDARY_PILL,
  StravaConsent,
  useControlAction,
} from "../../../../ui";
import { loadAgain } from "../../../../lib/browser/open-afresh";
import { whileFresh } from "../../../../lib/seen-revision";
import type { ConnectionShown, StravaStatus } from "../oauth";

/**
 * The server functions, handed in rather than imported: `../functions` pulls
 * in TanStack Start's virtual server entry, and no test can import a file
 * that reaches it.
 */
export interface StravaConnectProps {
  configured: boolean;
  /**
  T1 or T3, and on T3 the connection Disconnect is held to (#1408).
  */
  status: StravaStatus;
  runCount: number;
  disconnect: (input: { data: ConnectionShown }) => Promise<unknown>;
  /**
  Reads the page again when a Disconnect was refused for a reconnect since.
  */
  onStale?: (() => void) | undefined;
}

const DISCONNECT_LINK =
  "target inline-flex items-center self-start border-none bg-transparent p-0 text-body font-semibold text-ink underline underline-offset-4";

/**
 * Connect and disconnect (T1, T3). Not configured, nothing is drawn: never a
 * dead control. A failed Disconnect says what is still true, `STILL
 * CONNECTED`, and nothing snaps back, because nothing moves before the
 * server answers.
 *
 * There is no "reconnect" state: a runner who revokes us on Strava's side is
 * disconnected outright and sees the connect button.
 */
export function StravaConnect({
  configured,
  status,
  runCount,
  disconnect,
  onStale,
}: Readonly<StravaConnectProps>): JSX.Element | undefined {
  const [isConfirming, setIsConfirming] = useState(false);
  const cut = useControlAction({
    kicker: "Still connected",
    action: (shown: ConnectionShown) =>
      whileFresh(() => disconnect({ data: shown }), onStale),
    onSuccess: loadAgain,
  });

  if (!configured) return undefined;

  if (!status.connected) {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-body">So we can remind you to add your kit.</p>
        <StravaConsent />
        <p className="m-0 text-small text-muted">
          You&rsquo;ll approve this on Strava&rsquo;s own screen.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FormStatus>{cut.status}</FormStatus>
      {/* No athlete name: nothing stores one. */}
      <p data-part="connected" className="m-0 text-body">
        Connected. We&rsquo;ll remind you when a run lands.
      </p>
      {isConfirming ? (
        <div
          data-slot="disconnect-confirm"
          className="flex flex-col gap-3 border border-ink p-4"
        >
          <h2 className="m-0 font-display text-lead">Disconnect Strava?</h2>
          <dl className="m-0 flex flex-col gap-2">
            <KeptOrStops word="Kept">
              {runCount === 1
                ? "Your run, its kit and verdict"
                : `All ${String(runCount)} runs, their kits and verdicts`}
            </KeptOrStops>
            {/* Connecting only turns on a reminder, so disconnecting leaves
                adding runs by file untouched. */}
            <KeptOrStops word="Kept">
              Adding runs: upload any run&rsquo;s file, as always
            </KeptOrStops>
            <KeptOrStops word="Stops">The reminder after each run</KeptOrStops>
          </dl>
          <div className="flex flex-col gap-3 wide:flex-row wide:items-center">
            <button
              type="button"
              {...inFlight(cut.pending)}
              onClick={() => {
                void cut.run({ connectedAt: status.connectedAt });
              }}
              className={`target ${INK_PILL}`}
            >
              <PendingLabel
                label="Disconnect"
                pendingLabel="Disconnecting"
                pending={cut.pending}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsConfirming(false);
              }}
              className={`target ${SECONDARY_PILL}`}
            >
              Keep it
            </button>
          </div>
          <ControlFailureBand
            failure={cut.failure}
            onRetry={cut.retry}
            retryRef={cut.retryRef}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setIsConfirming(true);
          }}
          className={DISCONNECT_LINK}
        >
          Disconnect
        </button>
      )}
    </div>
  );
}

/**
 * One line of T3b's table — "same grammar as read/never": a mono word, in
 * the dialed colour for what stays and the cold one for what stops, then
 * the sentence. *"No scare copy, no red."*
 */
function KeptOrStops({
  word,
  children,
}: Readonly<{ word: "Kept" | "Stops"; children: ReactNode }>): JSX.Element {
  return (
    <div className="flex items-baseline gap-2">
      <dt>
        <Mono
          step="sm"
          className={word === "Kept" ? "text-dialed-text" : "text-cold-text"}
        >
          {word}
        </Mono>
      </dt>
      <dd className="m-0 text-body">{children}</dd>
    </div>
  );
}
