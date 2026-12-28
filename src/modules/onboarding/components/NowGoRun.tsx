import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import { CALL_VERDICT_THRESHOLD } from "../../../lib/contracts";
import {
  ACTION_PRIMARY,
  focusOnMount,
  Mono,
  SECONDARY_PILL,
  StravaConsent,
} from "../../../ui";
import { ONBOARDING_STEP_COUNT } from "../../../ui/OnboardingProgress";

/**
 * What the loop does with what a runner logs. The third line reads the
 * Call's own threshold, so moving that cannot leave this promise behind.
 */
const PROMISES: readonly string[] = [
  // Qualified: with no archive record, a runner can set conditions.
  "Weather comes with each run, fetched for when and where you ran.",
  "Each piece shows the temps it really works in for you.",
  `After ${String(CALL_VERDICT_THRESHOLD)} verdicts, the Call tells you what to wear.`,
];

/**
 * Screen P3, the close: an instruction and a promise. Nothing here
 * celebrates, because nothing has happened yet.
 *
 * `shouldFocusOffer`: the runner is back from a refused Strava receipt's
 * Try again, so focus lands on the offer's heading and the consent is the
 * next thing read.
 */
export function NowGoRun({
  shouldFocusOffer = false,
}: Readonly<{ shouldFocusOffer?: boolean | undefined }>): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      {/* The screen's one hi-viz band. Below 720 it bleeds to both edges
          and sits flush under the wordmark bar; from 720 it stays in the
          column. */}
      <div
        data-part="close-band"
        className="-mx-5 -mt-8 flex flex-col gap-3 bg-failure px-5 pb-6 pt-4 text-accent-ink wide:mx-0 wide:mt-0 wide:px-5"
      >
        <Steps />
        <h1 className="m-0 font-display text-display uppercase">Now go run.</h1>
      </div>

      {/* On the page's own ground: ink is the dark theme's. */}
      <div className="flex flex-col gap-5 desk:max-w-column">
        <p className="m-0 text-lead">
          Next time you finish a run, upload it and tell us what you wore.
          That&rsquo;s all there is to it.
        </p>

        <div className="flex flex-col gap-3">
          <h2 className="m-0 text-muted">
            <Mono step="xs">What happens as you log</Mono>
          </h2>
          <ol
            role="list"
            className="m-0 flex list-none flex-col border-t border-hairline p-0"
          >
            {PROMISES.map((promise, index) => (
              <li
                key={promise}
                className="flex items-start gap-3 border-b border-hairline py-3"
              >
                {/* Drawn only: the list position already says it. */}
                <Mono step="sm" isUnheard className="pt-1 text-muted">
                  {String(index + 1).padStart(2, "0")}
                </Mono>
                <span className="text-body">{promise}</span>
              </li>
            ))}
          </ol>
        </div>

        <StravaOffer shouldFocus={shouldFocusOffer} />

        <div className="flex flex-col gap-3 wide:flex-row wide:items-center">
          <Link to="/runs/new" className={`target ${ACTION_PRIMARY}`}>
            I have a run to upload
          </Link>
          <Link to="/" className={`target ${SECONDARY_PILL}`}>
            Done for now
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Every segment filled, one per onboarding step. `aria-hidden`, and not a
 * `progressbar`: it repeats the heading, and a bar that is always full
 * reports nothing.
 */
function Steps(): JSX.Element {
  return (
    <div aria-hidden="true" className="flex gap-1 desk:max-w-column">
      {Array.from({ length: ONBOARDING_STEP_COUNT }, (_, step) => (
        // On the hi-viz band, so the accent's ink: `bg-ink` is chalk on a
        // dark page (T2 rule 02, design 185).
        <div key={step} className="h-1 flex-1 bg-accent-ink" />
      ))}
    </div>
  );
}

/**
 * The optional Strava connect. The consent says in full what is read and
 * what never is, before the button, so no shorter version is written here
 * that could drift from it.
 */
function StravaOffer({
  shouldFocus,
}: Readonly<{ shouldFocus: boolean }>): JSX.Element {
  return (
    <div className="flex flex-col gap-3 rounded-sheet bg-panel p-4">
      <div className="flex flex-col gap-1">
        <h2
          ref={shouldFocus ? focusOnMount : undefined}
          tabIndex={shouldFocus ? -1 : undefined}
          className="m-0 text-body font-semibold"
        >
          Connect Strava
        </h2>
        <span className="text-micro text-muted">
          So we can remind you. Optional.
        </span>
      </div>
      <StravaConsent from="onboarding" />
    </div>
  );
}
