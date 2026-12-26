import { Fragment } from "react";
import type { JSX } from "react";

import { STRAVA_CONSENT, stravaConsentText } from "../lib/copy";
import type { ConsentRun } from "../lib/copy";
import type { StravaOrigin } from "../lib/strava-origin";
import { PathWords } from "./PathWords";
import { StravaButton } from "./StravaButton";

/**
 * The consent Strava's API Policy §2.1 asks for, then Strava's own Connect
 * button.
 *
 * **The only way to draw the button.** `ui/index.ts` exports this and not
 * `StravaButton`, so no screen can offer the OAuth redirect without the
 * disclosure in front of it: always visible, above the button, and first in
 * reading order.
 *
 * Plain paragraphs with run-in lead-ins, so the consent is read as sentences
 * rather than as a form (D-143).
 */
export function StravaConsent({
  from,
}: Readonly<{
  /**
  The screen the trip starts on, when it is not T1 — `StravaButton`'s.
  */
  from?: StravaOrigin | undefined;
}>): JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <div data-slot="strava-consent" className="flex flex-col gap-2">
        {STRAVA_CONSENT.map((paragraph) => (
          <p key={stravaConsentText(paragraph)} className="m-0 text-small">
            {paragraph.map((run, index) => (
              <Fragment key={run.text}>
                {index === 0 ? undefined : " "}
                <Run run={run} />
              </Fragment>
            ))}
          </p>
        ))}
      </div>
      <StravaButton from={from} />
    </div>
  );
}

/**
 * One run: its lead-in, then the text. A `span`, not `strong`, which a screen
 * reader announces around each lead-in, breaking the consent into fragments.
 */
function Run({ run }: Readonly<{ run: ConsentRun }>): JSX.Element {
  if (run.lead === undefined) return <PathWords text={run.text} />;
  return (
    <>
      <span data-part="consent-lead" className="font-semibold">
        {run.lead}
      </span>{" "}
      <PathWords text={run.text} />
    </>
  );
}
