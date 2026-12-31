import { Fragment, useEffect, useState } from "react";
import type { JSX } from "react";

import {
  ControlFailureBand,
  INK_PILL,
  inFlight,
  Mono,
  PendingLabel,
  SECONDARY_PILL,
  Sheet,
} from "../../../ui";
import type { ControlAction } from "../../../ui";
import { runsLabel } from "../../../lib/runs-label";

/**
 * What a delete takes and what it leaves, as round 26 #3 lists them
 * under `IF YOU DELETE IT`. The band row is absent when the piece has no
 * record in any band — a run with no verdict, or no weather, is in none —
 * because "Its record in 0 temperature ranges" is a cost of nothing. It is absent too
 * while the count is on its way, and when it could not be had: the sheet
 * never waits on it, and never fails for it (law 5).
 */
function costRows(
  runCount: number,
  bandCount: number | undefined,
): { kind: "goes" | "stays"; text: string }[] {
  const kit =
    runCount === 1
      ? "It comes off the kit of its 1 run"
      : `It comes off the kit of all ${runsLabel(runCount)}`;
  // Which bands, said (round 71 #424): "bands" alone is our word.
  const record =
    bandCount === 1
      ? "Its record in 1 temperature range"
      : `Its record in ${String(bandCount)} temperature ranges`;
  return [
    { kind: "goes", text: kit },
    // Not yet counted, or not countable, reads as no record at all.
    ...((bandCount ?? 0) > 0 ? [{ kind: "goes" as const, text: record }] : []),
    {
      kind: "stays",
      text: "Every run and verdict, and the rest of each kit",
    },
  ];
}

/**
 * The word each row starts with, drawn **in ink**: hue means verdict, and
 * what a delete takes or leaves is not one.
 */
const ROW_WORD = {
  goes: "Goes",
  stays: "Stays",
} as const;

/**
 * How many 5 °C bands the piece has a verdicted run in, asked when the sheet
 * opens and not with the page: the count walks every run in the piece, then
 * the weather, for one line most views never see.
 *
 * `undefined` until it arrives or if the asking fails, and the row stays out.
 */
function useBandCount(
  isOpen: boolean,
  itemId: string,
  countBands: BandCount,
): number | undefined {
  const [count, setCount] = useState<number | undefined>();
  useEffect(() => {
    if (!isOpen) return;
    void countBands({ data: { itemId } })
      .then(setCount)
      .catch(() => {
        setCount(undefined);
      });
  }, [isOpen, itemId, countBands]);
  return count;
}

/**
 * Feed's band count, in the server function's own shape so the route
 * hands it over as it is: `undefined` when the count failed.
 */
export type BandCount = (input: {
  data: { itemId: string };
}) => Promise<number | undefined>;

/**
Retire is the sheet's primary, a confirm's ink pill; the delete is secondary.
*/
const RETIRE_LOOK = INK_PILL;
const DELETE_LOOK = SECONDARY_PILL;

/**
 * The sheet's heading and first sentence. Round 26's offer of retiring is
 * made to a piece in use; one already retired is asked about the delete
 * alone and told why there is no other offer (#2292; the owner's words,
 * 2026-12-24).
 */
function sheetWords(
  name: string,
  runCount: number,
  isRetired: boolean,
): { heading: string; lead: string } {
  const on = `It's on ${runsLabel(runCount)}.`;
  return isRetired
    ? {
        heading: `Delete the ${name}?`,
        lead: `${on} It's already retired, so it won't show up when you pick a kit.`,
      }
    : {
        heading: `Delete the ${name}? Retire it instead.`,
        lead: `${on} Retire it and it won't show when you pick a kit, but its history stays.`,
      };
}

/**
 * Round 26 #3, "Y Delete with runs": deleting a piece that has runs asks
 * whether to retire it instead — **retire, don't delete**, said as the
 * sheet's shape. Retire it is the ink pill, the delete the hairline pill
 * (R58·306), and Cancel below both. The sheet is the confirm, so the
 * delete goes straight through with no second one.
 *
 * Its own sheet rather than `ConfirmSheet`, which has one action: this
 * one has two, and each wears its own failure band under its own button,
 * so a failure is always shown against the action that failed. Focus
 * lands on Cancel, as it lands on Keep it in round 22's confirm: nothing
 * is taken away by the key a runner presses without reading.
 */
export function DeleteWithRuns({
  open,
  itemId,
  name,
  runCount,
  countBands,
  retire,
  remove,
  onClose,
}: Readonly<{
  open: boolean;
  itemId: string;
  /**
  The garment's own name — "Delete the Pegasus 40?".
  */
  name: string;
  runCount: number;
  /**
  Asked, on opening, how many 5 °C bands the piece has a record in.
  */
  countBands: BandCount;
  /**
   * Absent for a piece already retired (#2292): Retire it was the sheet's
   * main button there too, and pressing it retired the piece again and
   * left for the closet. The sheet then asks only about the delete
   * (`sheetWords`).
   */
  retire: ControlAction<[]> | undefined;
  remove: ControlAction<[]>;
  onClose: () => void;
}>): JSX.Element {
  const { heading, lead } = sheetWords(name, runCount, retire === undefined);
  const bandCount = useBandCount(open, itemId, countBands);
  const choices = [
    ...(retire === undefined
      ? []
      : [
          {
            action: retire,
            label: "Retire it",
            pendingLabel: "Retiring",
            look: RETIRE_LOOK,
          },
        ]),
    {
      action: remove,
      label: "Delete it and its record",
      pendingLabel: "Deleting",
      look: DELETE_LOOK,
    },
  ];
  // One guard for both: a retire in flight is no moment to start a
  // delete, nor the other way round. Held off by `aria-disabled` and the
  // handler, never `disabled`, which drops focus and stops announcing.
  const isBusy = choices.some((choice) => choice.action.pending);
  // Held as state so the effect runs again once the button has mounted: on
  // a sheet that mounts already open, the first pass sees no button.
  const [cancel, setCancel] = useState<HTMLButtonElement | undefined>();
  useEffect(() => {
    if (!open) return;
    cancel?.focus();
  }, [open, cancel]);

  return (
    <Sheet open={open} onClose={onClose} label={heading}>
      <div
        data-part="sheet"
        data-state="delete-with-runs"
        className="flex flex-col gap-4"
      >
        <p className="m-0 text-body">{lead}</p>
        {/* One label column, so every sentence starts at the same edge. */}
        <div
          data-part="cost"
          className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-hairline pt-3"
        >
          <Mono step="xs" className="col-span-2 text-muted">
            If you delete it
          </Mono>
          <ul
            role="list"
            className="col-span-2 m-0 grid list-none grid-cols-subgrid gap-y-2 p-0"
          >
            {costRows(runCount, bandCount).map((row) => (
              <li
                key={row.text}
                className="col-span-2 grid grid-cols-subgrid items-baseline"
              >
                <Mono step="xs" className="text-ink">
                  {ROW_WORD[row.kind]}
                </Mono>
                <span className="text-small">{row.text}</span>
              </li>
            ))}
          </ul>
          <p className="col-start-2 m-0 text-small">
            This can&apos;t be undone.
          </p>
        </div>
        {/* Each action with its own band directly under it, so a failure
            is shown against the action that failed. */}
        {choices.map((choice) => (
          <Fragment key={choice.label}>
            <button
              type="button"
              {...inFlight(isBusy)}
              onClick={() => {
                if (isBusy) return;
                void choice.action.run();
              }}
              // `target` at the site, where the hit-area check reads it.
              className={`target ${choice.look}`}
            >
              <PendingLabel
                label={choice.label}
                pendingLabel={choice.pendingLabel}
                pending={choice.action.pending}
              />
            </button>
            <ControlFailureBand
              failure={choice.action.failure}
              onRetry={choice.action.retry}
              retryRef={choice.action.retryRef}
            />
          </Fragment>
        ))}
        <button
          type="button"
          ref={(node) => {
            setCancel(node ?? undefined);
          }}
          onClick={onClose}
          className="target w-full cursor-pointer border-none bg-transparent px-4 py-3 text-body font-semibold text-label"
        >
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
