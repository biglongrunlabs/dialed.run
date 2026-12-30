import type { JSX } from "react";

import { FailureBand } from "../../../../ui";

/**
 * NOT RENAMED, the rename's control band (round 35 #45 on D1, round 38
 * #60 on D8). No Try again: the sentence says to press Rename, which is
 * right above it.
 *
 * Its own file because Review renders it as well as D8.
 */
export function NotRenamedBand({
  message,
}: Readonly<{ message: string }>): JSX.Element {
  return (
    <FailureBand
      kicker="Not renamed"
      message={message}
      part="control-failure"
    />
  );
}
