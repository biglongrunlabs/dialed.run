import type { JSX } from "react";

import { Bracketed, dotted, Spoken } from "../../../../ui";
import type { TodayCounts } from "../desk";

/**
 * Review's header on the Desk, its tally shown even at zero. The rail's badge
 * reads the same counts, so the two cannot disagree.
 */
export function ReviewHeading({
  counts,
}: Readonly<{
  counts: Pick<TodayCounts, "waiting" | "decidedToday">;
}>): JSX.Element {
  return (
    <div className="flex flex-wrap items-baseline gap-3">
      {/* Focusable from script only: where focus lands when the last of
          Review's "Held in the last day" lines is released (round 45 #103). */}
      <h1 tabIndex={-1} className="m-0 font-display text-title uppercase">
        Review
      </h1>
      <Bracketed step="xs" className="text-muted">
        {/* The dot is drawn, the comma said (#1639 A10). */}
        <Spoken
          {...dotted(
            `${String(counts.waiting)} waiting`,
            `${String(counts.decidedToday)} decided today`,
          )}
        />
      </Bracketed>
    </div>
  );
}
