import { useState } from "react";
import type { JSX } from "react";

import { SECONDARY_PILL, Sheet, useUnconfirmedRefusal } from "../../../ui";
import type { CountInTotalsPress, CountInTotalsState } from "../inputs";
import { useFollowedState } from "./saved-switch";
import { TotalsSwitch } from "./TotalsSwitch";

/**
 * A3's sub-line in the PRIVATE state (D-108 E):
 *
 * - **Unconfirmed**: the run saves private (D-50) and counts in no total
 *   (D-108 C), so there is no totals sentence and no Change.
 * - **Counted**: the disclosure, with Change.
 * - **Opted out**: only that other runners won't see the run. Not "only
 *   you": private means not shown to other runners or the public (D-121).
 *
 * **Change opens a sheet over the form**, never in place of it, so the
 * verdict, chips and tags being picked are not unmounted. The sheet holds
 * the totals switch alone: the sharing default is a form of its own, and
 * a form cannot sit inside A3's.
 */
export const CONFIRM_LINK = "Confirm your email";
const PRIVATE_UNCONFIRMED_REST =
  " to share. This run will be saved as private.";
export const PRIVATE_UNCONFIRMED = `${CONFIRM_LINK}${PRIVATE_UNCONFIRMED_REST}`;
export const PRIVATE_NOT_SHOWN = "Other runners won't see this run.";
export const PRIVATE_COUNTED =
  "Its kit and verdict still count, anonymously, in the guides.";
/**
Change's name: what it changes, which "Change" alone does not say.
*/
export const CHANGE_NAME = "Change whether runs count in the guides";

const LINE = "text-small text-muted";

/**
 * A press inside the line. A full 44 target with its box pulled back
 * (`-my-3.5`: 44 less 28 is under one TYPE.small line), so it does not
 * open a gap in a two-line sentence.
 */
const IN_LINE_BUTTON =
  "target -my-3.5 cursor-pointer border-none bg-transparent p-0 text-small font-semibold text-ink underline underline-offset-4";

/**
 * A3's hold on the totals switch: its value and revision as A3 loaded
 * them (design 321, #1403), its save, and the page's re-read after a
 * press the switch had moved on from.
 */
export interface TotalsHold {
  countInTotals: boolean;
  revision: number;
  save: (input: { data: CountInTotalsPress }) => Promise<CountInTotalsState>;
  onStale?: (() => void) | undefined;
}

export function PrivateRunLine({
  hintId,
  isVerified,
  totals,
}: Readonly<{
  /**
   * The id A3's switch is described by. The line carries it and the sheet
   * sits beside it, so the switch's description is the sentence and never
   * the sheet's contents.
   */
  hintId: string;
  isVerified: boolean;
  totals: TotalsHold;
}>): JSX.Element {
  const [isCounted, setIsCounted] = useFollowedState(
    totals.countInTotals,
    totals.revision,
  );
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const askToConfirm = useUnconfirmedRefusal();

  if (!isVerified) {
    // With no answer above (a render without the root) there is no sheet
    // to open, so the words stand as text rather than a press that does
    // nothing.
    return (
      <span id={hintId} className={LINE}>
        {askToConfirm === undefined ? (
          CONFIRM_LINK
        ) : (
          <button
            type="button"
            onClick={() => {
              askToConfirm("share");
            }}
            className={IN_LINE_BUTTON}
          >
            {CONFIRM_LINK}
          </button>
        )}
        {PRIVATE_UNCONFIRMED_REST}
      </span>
    );
  }
  return (
    <>
      {/* The id is on the sentences alone, so the description never
          ends "… Change". */}
      <span className={LINE}>
        <span id={hintId}>
          {isCounted
            ? `${PRIVATE_NOT_SHOWN} ${PRIVATE_COUNTED}`
            : PRIVATE_NOT_SHOWN}
        </span>
        {isCounted ? (
          <>
            {" "}
            <button
              type="button"
              aria-label={CHANGE_NAME}
              onClick={() => {
                setIsSheetOpen(true);
              }}
              className={IN_LINE_BUTTON}
            >
              Change
            </button>
          </>
        ) : undefined}
      </span>
      <Sheet
        open={isSheetOpen}
        onClose={() => {
          setIsSheetOpen(false);
        }}
        label="Privacy"
      >
        <div className="flex flex-col gap-6">
          <TotalsSwitch
            initial={isCounted}
            initialRevision={totals.revision}
            // The sheet opens only from Change, which only a confirmed
            // runner's line has.
            isVerified
            save={totals.save}
            onSaved={setIsCounted}
            onStale={totals.onStale}
          />
          <button
            type="button"
            onClick={() => {
              setIsSheetOpen(false);
            }}
            className={`target ${SECONDARY_PILL}`}
          >
            Done
          </button>
        </div>
      </Sheet>
    </>
  );
}
