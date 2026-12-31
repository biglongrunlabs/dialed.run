import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import { Icon } from "../../../../ui";

/**
 * "← Back" above A2's and A3's titles. It goes to the run, not the step
 * before: A2 for a run that already has its kit sends the runner on to A3, so
 * from A3 it is nowhere to go back to. Heard "Back to run", to say so.
 */
export function BackToRun({ runId }: Readonly<{ runId: string }>): JSX.Element {
  return (
    <Link
      to="/runs/$runId"
      params={{ runId }}
      className="target inline-flex items-center gap-2 self-start text-body text-ink no-underline"
    >
      <Icon name="back" size={20} />
      Back<span className="sr-only"> to run</span>
    </Link>
  );
}
