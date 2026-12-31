import type { JSX } from "react";

import { ConfirmSheet } from "../../../ui";
import type { ControlAction } from "../../../ui";

export type ConfirmKind = "retire" | "delete";

/**
The primary's verb repeats the verb that opened the sheet, in flight too.
*/
const VERBS: Record<ConfirmKind, { verb: string; pending: string }> = {
  retire: { verb: "Retire", pending: "Retiring" },
  delete: { verb: "Delete", pending: "Deleting" },
};

/**
 * What retiring keeps, with its leading space. Nothing for a piece with no
 * runs, which has none to keep.
 */
function keptSentence(runCount: number): string {
  if (runCount === 0) return "";
  if (runCount === 1) return " Its 1 run and verdict stay, and still count.";
  return ` Its ${String(runCount)} runs and verdicts stay, and still count.`;
}

/**
 * Delete is only asked here of a piece with no runs: one with runs gets
 * `DeleteWithRuns`, which lists what goes.
 */
function body(kind: ConfirmKind, runCount: number): string {
  return kind === "delete"
    ? "This can't be undone."
    : `It leaves your closet and won't show when you pick a kit.${keptSentence(runCount)} You can bring it back.`;
}

/**
The retire and delete confirm, in `ConfirmSheet`'s frame.
*/
export function GarmentConfirm({
  kind,
  name,
  runCount,
  action,
  onClose,
}: Readonly<{
  kind: ConfirmKind | undefined;
  name: string;
  runCount: number;
  /**
   * The confirmed action, owned by the screen: its status sentence belongs
   * in the screen's one status region, and its kicker names what is still
   * true of this garment, which the screen knows.
   */
  action: ControlAction<[]>;
  onClose: () => void;
}>): JSX.Element {
  const shown = kind ?? "retire";
  return (
    <ConfirmSheet
      open={kind !== undefined}
      state={`confirm-${shown}`}
      heading={`${VERBS[shown].verb} the ${name}?`}
      body={body(shown, runCount)}
      verb={VERBS[shown].verb}
      pendingVerb={VERBS[shown].pending}
      action={action}
      onClose={onClose}
    />
  );
}
