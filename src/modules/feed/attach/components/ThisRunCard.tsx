import type { JSX } from "react";

import type { Units } from "../../../../lib/contracts";
import { measuredLine } from "../../../../lib/contracts/measures";
import {
  PRECIP_WORD,
  precipClassOf,
} from "../../../../lib/contracts/temperature";
import { dayLabel, viewerClockLabel } from "../../../../lib/dates";
import { Dotted, Mono, RailCard, Spoken } from "../../../../ui";
import type { Conditions } from "../../conditions/conditions";

/**
 * The desk rail's first card on A2 and A3. One component, so the two steps of
 * one flow cannot describe the same run two ways.
 *
 * The day and time read on `clockZone`: the run's own zone, else its runner's
 * home zone. A time read on UTC says so: an unmarked UTC time is never printed
 * (P2a-02).
 */
export function ThisRunCard({
  run,
  units,
}: Readonly<{
  run: {
    startedAt: number;
    distanceM: number;
    durationS: number;
    clockZone: string | undefined;
    conditions: Conditions | undefined;
  };
  units: Units;
}>): JSX.Element {
  const { conditions, clockZone } = run;
  // `homeZone` is the clock's name in `lib/dates`; here it is the run's,
  // which `runs/run-clock.ts` reads the same way.
  const clock = viewerClockLabel(run.startedAt, { homeZone: clockZone });
  return (
    <RailCard
      // Dots drawn, commas said (#1639).
      title={
        <Dotted
          parts={["This run", dayLabel(run.startedAt, clockZone), clock]}
        />
      }
    >
      <Mono step="sm">
        {/* Lines of measures (round 52 #158): drawn, and said in words. */}
        <Spoken
          {...measuredLine(
            [
              [{ kind: "distance", distanceM: run.distanceM, spaced: true }],
              [{ kind: "duration", durationS: run.durationS }],
            ],
            units,
          )}
        />
      </Mono>
      {conditions === undefined ? undefined : (
        <>
          <Mono step="sm" className="text-dialed-text">
            <Spoken
              {...measuredLine(
                [
                  [
                    {
                      kind: "temp",
                      tempC: conditions.tempC,
                      withLetter: true,
                    },
                    {
                      kind: "word",
                      word: PRECIP_WORD[precipClassOf(conditions.precipMm)],
                    },
                  ],
                  [
                    {
                      kind: "temp",
                      tempC: conditions.feelsLikeC,
                      feels: "feels",
                    },
                  ],
                ],
                units,
              )}
            />
          </Mono>
          {/* No credit of its own: the header above credits this reading,
              and at the desk, the only width this rail is drawn, it is on
              screen with it. Once per screen (R55·170, R58·304). */}
        </>
      )}
    </RailCard>
  );
}
