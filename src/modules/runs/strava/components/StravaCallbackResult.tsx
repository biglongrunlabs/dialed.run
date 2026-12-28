import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import type { StravaOrigin } from "../../../../lib/strava-origin";
import { INK_PILL, Mono, Page } from "../../../../ui";

/**
 * What the runner sees after Strava sends them back. The exchange happens in
 * the route's loader, so there is no button for a one-shot code; this only
 * draws the answer, apart from the route so a test can reach it.
 *
 * **Connected must not promise an import.** Strava's webhook only makes a
 * reminder and no activity data is stored: we remind, the runner adds the
 * file.
 *
 * **Full has its own receipt** (STR-6) and no Try again: Strava caps how
 * many runners a new app may connect, so a retry would be refused again.
 */
export function StravaCallbackResult({
  result,
  from,
  configured,
}: Readonly<{
  result: { ok: true } | { ok: false; reason: string; full: boolean };
  /**
  Where the trip started when it was not T1 — P3 — for Try again.
  */
  from: StravaOrigin | undefined;
  /**
   * Whether this deployment can talk to Strava at all. Not configured,
   * there is nothing to try again, so no Try again.
   */
  configured: boolean;
}>): JSX.Element {
  return (
    <Page title="Strava">
      {result.ok ? (
        <Connected />
      ) : (
        <NotConnected result={result} from={from} configured={configured} />
      )}
    </Page>
  );
}

const RECEIPT = "flex flex-col gap-2 border border-ink p-4";

const RECEIPT_PILL = `target ${INK_PILL} no-underline`;

function Connected(): JSX.Element {
  return (
    <>
      <div data-slot="receipt" className={RECEIPT}>
        <Mono step="xs" className="text-dialed-text">
          Connected
        </Mono>
        <h2 className="m-0 text-lead font-bold">Strava connected.</h2>
        <p className="m-0 text-body">
          After each run, we&rsquo;ll remind you to add it here. You upload the
          file (GPX, TCX or FIT) from your watch or a Strava export, then add
          what you wore.
        </p>
        <p className="m-0 text-small text-muted">
          We don&rsquo;t copy runs from Strava.
        </p>
      </div>
      <Link to="/runs/strava" className={RECEIPT_PILL}>
        Continue
      </Link>
    </>
  );
}

function NotConnected({
  result,
  from,
  configured,
}: Readonly<{
  result: { full: boolean };
  from: StravaOrigin | undefined;
  configured: boolean;
}>): JSX.Element {
  // Try again goes back to the consent, not straight to the redirect:
  // Strava's API Policy §2.1 is met by it being read before every trip to
  // the authorize screen. `again` focuses the heading, so it is read next.
  const canTryAgain = configured && !result.full;
  return (
    <>
      {result.full ? (
        <div data-slot="receipt" data-state="full" className={RECEIPT}>
          <Mono step="xs" className="text-muted">
            Strava is full
          </Mono>
          <p className="m-0 text-body">
            Strava lets a new app connect only a few runners while it is
            reviewed, and dialed.run is at that limit.
          </p>
          <p className="m-0 text-small text-muted">
            You can still add every run by uploading its file.
          </p>
        </div>
      ) : (
        <div data-slot="receipt" className={RECEIPT}>
          <Mono step="xs">Not connected</Mono>
          <p className="m-0 text-body">
            Strava didn&rsquo;t connect. You can still add runs by uploading
            their files.
          </p>
        </div>
      )}
      {/* R39 draws one pill. Where trying again would be refused again,
          or cannot be tried, the one way on is Not now. */}
      {canTryAgain ? (
        <Link
          to={from === "onboarding" ? "/onboarding/done" : "/runs/strava"}
          search={{ again: true }}
          className={RECEIPT_PILL}
        >
          Try again
        </Link>
      ) : (
        <Link to="/runs" className={RECEIPT_PILL}>
          Not now
        </Link>
      )}
    </>
  );
}
