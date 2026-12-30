import type { JSX } from "react";

import type { RunRemoval } from "../run-removals";
import { ContentRemoved } from "../../notices/components/NoticeBand";

/**
 * Where the Desk took something off a runner's run (R-140): one band per
 * removal, newest first, each saying why. Only the run's author is handed
 * any.
 */
export function RunRemovals({
  removals,
}: Readonly<{ removals: readonly RunRemoval[] }>): JSX.Element | undefined {
  if (removals.length === 0) return undefined;
  return (
    <div data-part="run-removals" className="flex flex-col gap-3">
      {removals.map((removal) => (
        <ContentRemoved
          key={removal.id}
          subjectType={removal.subjectType}
          action={removal.action}
          reason={removal.reason}
        />
      ))}
    </div>
  );
}
