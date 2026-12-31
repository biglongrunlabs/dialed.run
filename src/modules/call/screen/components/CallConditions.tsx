import type { JSX } from "react";

import { Mono, Spoken, WeatherAttribution } from "../../../../ui";
import { words } from "../../evidence";
import type { RunnersMatched } from "../view";
import { runnersWords } from "../words";

/**
 * B2's RUNNERS IN THESE CONDITIONS, matched on the Call hour's feels-like
 * rather than now's: the dialed count and the window the match widened to, with
 * the weather credit under the band (D-144). Under five runners `call/tab`
 * gives none and nothing is drawn.
 */
export function CallConditions({
  runners,
}: Readonly<{ runners: RunnersMatched | undefined }>): JSX.Element | undefined {
  if (runners === undefined) return undefined;
  return (
    <div className="flex flex-col gap-2">
      <section
        data-part="call-conditions"
        aria-labelledby="call-conditions-title"
        className="flex flex-col gap-1 rounded-card bg-teal px-5 py-4 text-accent-ink"
      >
        <h2 id="call-conditions-title" className="m-0">
          <Mono step="xs">{words.runnersTitle.text}</Mono>
        </h2>
        <Mono step="sm" className="font-semibold">
          <Spoken {...runnersWords(runners)} />
        </Mono>
      </section>
      <WeatherAttribution />
    </div>
  );
}
