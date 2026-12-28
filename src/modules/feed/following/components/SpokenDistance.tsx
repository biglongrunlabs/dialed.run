import type { JSX } from "react";

import type { Units } from "../../../../lib/contracts";
import { measuredLine } from "../../../../lib/contracts/measures";
import { Spoken } from "../../../../ui";

/**
 * A run's distance on the feed's card and a profile's row: drawn spaced, in
 * the viewer's unit ("8.1 mi"), and said in words ("8.1 miles").
 */
export function SpokenDistance({
  distanceM,
  units,
}: Readonly<{ distanceM: number; units: Units }>): JSX.Element {
  return (
    <Spoken
      {...measuredLine(
        [[{ kind: "distance", distanceM, spaced: true }]],
        units,
      )}
    />
  );
}
