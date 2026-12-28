import type { JSX } from "react";

import { counted } from "../../../../lib/counted";
import { Bracketed, Mono, Spoken, WeatherAttribution } from "../../../../ui";
import type { CoverageRung } from "../view";
import { ListCaption } from "./ListCaption";
import { SCREEN_WORDS } from "../words";

/**
 * YOUR COVERAGE on the Call tab: one rung per band in the runner's range, gaps
 * included, coldest first.
 *
 * The bands are read from the provider's observations, so the credit sits
 * directly under the last rung (D-144).
 */
export function CoverageRungs({
  rungs,
}: Readonly<{ rungs: readonly CoverageRung[] }>): JSX.Element | undefined {
  if (rungs.length === 0) return undefined;
  return (
    <section data-part="coverage" className="flex flex-col">
      <ListCaption>{SCREEN_WORDS.coverage}</ListCaption>
      <ul role="list" className="m-0 flex list-none flex-col p-0">
        {rungs.map((rung) => (
          <Rung key={rung.bandFloorC} rung={rung} />
        ))}
      </ul>
      <div className="pt-2">
        <WeatherAttribution isSmall />
      </div>
    </section>
  );
}

function Rung({ rung }: Readonly<{ rung: CoverageRung }>): JSX.Element {
  return (
    <li className="flex min-h-9 items-center justify-between gap-3 border-b border-hairline">
      <span className="text-body font-semibold">
        <Spoken shown={rung.label} said={rung.said} />
      </span>
      {rung.verdicts === 0 ? (
        <Mono step="xs" className="text-muted">
          {SCREEN_WORDS.noneYet}
        </Mono>
      ) : (
        <Bracketed step="xs">
          {counted(rung.verdicts, "verdict", "verdicts")}
        </Bracketed>
      )}
    </li>
  );
}
