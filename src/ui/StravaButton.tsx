import { Link } from "@tanstack/react-router";
import type { JSX } from "react";
import { useState } from "react";

import type { StravaOrigin } from "../lib/strava-origin";
import { PendingLabel } from "./form";
import { Mono } from "./Mono";

/**
 * Strava's official "Connect with Strava" button. Draw it through
 * `StravaConsent`, which puts the disclosure in front of it.
 *
 * Strava's terms (`public/strava/NOTICE.txt`) forbid altering the asset, so it
 * is used as the image file, 48 tall, and the in-flight words show beside it,
 * never on it. There is no "Powered by Strava" mark because we show no Strava
 * data.
 *
 * `reloadDocument`, because `/runs/strava-connect` is a server redirect and
 * not a screen.
 *
 * `from` names a screen other than T1 the trip started on (P3), so a refused
 * receipt's Try again goes back there.
 */
export function StravaButton({
  from,
}: Readonly<{ from?: StravaOrigin | undefined }>): JSX.Element {
  const [isConnecting, setIsConnecting] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        to="/runs/strava-connect"
        search={{ from }}
        reloadDocument
        data-part="strava-button"
        onClick={() => {
          setIsConnecting(true);
        }}
        className="target inline-flex shrink-0"
      >
        <img
          src="/strava/btn_strava_connect_with_orange.svg"
          alt="Connect with Strava"
          width={237}
          height={48}
          className="block h-12 w-auto"
        />
      </Link>
      {/* Only while it waits (#630 F-07): held at rest, its reserved width
          wrapped onto a line of its own at 390 and left a void under the
          button. */}
      {isConnecting ? (
        <Mono step="sm" className="text-label">
          <PendingLabel label="" pendingLabel="Connecting" pending />
        </Mono>
      ) : undefined}
    </div>
  );
}
