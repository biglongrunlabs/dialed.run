import type { JSX } from "react";

import { ConfirmLink } from "../../../ui";

/**
 * Deleting a run from its own page (SAF-3). The sheet names the entry, its
 * photos and any uploaded file, because a runner may not know the entry
 * hangs on the run.
 */
export function DeleteRun({
  runId,
  deleteRun,
  onDeleted,
}: Readonly<{
  runId: string;
  deleteRun: (input: { data: { runId: string } }) => Promise<unknown>;
  /**
  Where the runner lands — the run has no page any more.
  */
  onDeleted: () => Promise<void>;
}>): JSX.Element {
  return (
    <div data-part="delete-run" className="flex flex-col items-start">
      <ConfirmLink
        label="Delete this run"
        heading="Delete this run?"
        body="This deletes the run from your log. This can't be undone."
        verb="Delete"
        pendingVerb="Deleting"
        kicker="Not deleted"
        state="confirm-delete-run"
        act={async () => {
          await deleteRun({ data: { runId } });
          await onDeleted();
        }}
      />
    </div>
  );
}
