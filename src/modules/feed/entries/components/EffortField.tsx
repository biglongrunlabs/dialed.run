import { useState } from "react";

import { effortSchema, effortWords } from "../../../../lib/contracts";
import type { Effort } from "../../../../lib/contracts";
import { INK_HOVER_CLASS, Mono, Spoken } from "../../../../ui";
import type { RunEffort } from "../entries";

/**
 * A3's effort, as design G5 rules it: the four efforts, the watch's
 * prefill drawn selected exactly like a runner's own pick, and saved if
 * left alone.
 *
 * `pickedByRunner` is what the save sends: the run already holds the
 * watch's effort, so only a tap has anything to write, and the tap is what
 * makes the effort the runner's (`effort_source = runner`). Any tap counts,
 * even on the chip already chosen. The prefill never comes back.
 */
export function useEffortPick(initial: RunEffort | undefined) {
  const [effort, setEffort] = useState(initial?.chosen);
  const [pickedByRunner, setPickedByRunner] = useState(false);
  return {
    effort,
    pickedByRunner,
    // The watch's rating, while the watch's pick still stands.
    watchRpe: pickedByRunner ? undefined : initial?.watchRpe,
    pick: (next: Effort) => {
      setEffort(next);
      setPickedByRunner(true);
    },
  };
}

const LABEL_ID = "verdict-effort";
const SOURCE_ID = "verdict-effort-source";

/**
 * An effort chip, drawn at 32 and hit at 44. The focus ring is the chip's,
 * since the radio inside it holds focus.
 */
const EFFORT_CHIP_BASE =
  "relative flex h-8 cursor-pointer items-center justify-center gap-1 rounded-pill border px-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

const EFFORT_CHIP_CLASS = {
  chosen: `${EFFORT_CHIP_BASE} border-ink bg-ink text-ground`,
  chosenLive: `${EFFORT_CHIP_BASE} border-ink bg-ink text-ground ${INK_HOVER_CLASS}`,
  resting: `${EFFORT_CHIP_BASE} border-hairline text-quiet`,
} as const;

/**
 * The radio, over its chip and six pixels proud above and below, so the
 * control itself is the 44 target: a label's `::before` (`target-seam`) is
 * not the radio's own box.
 */
const EFFORT_RADIO =
  "absolute inset-x-0 top-1/2 m-0 h-target w-full -translate-y-1/2 cursor-pointer appearance-none opacity-0";

function effortChipClass(isChosen: boolean, isReadOnly: boolean): string {
  if (!isChosen) return EFFORT_CHIP_CLASS.resting;
  return isReadOnly ? EFFORT_CHIP_CLASS.chosen : EFFORT_CHIP_CLASS.chosenLive;
}

/**
 * EFFORT, and beside it where a watch's prefill came from, the only thing
 * that marks it as a suggestion.
 *
 * Four native radios, so a choice is heard as one of a set. A tap is read
 * off the click, not only the change: a tap on the chosen one changes
 * nothing and still counts (`useEffortPick`).
 */
export function EffortField({
  effort,
  watchRpe,
  readOnly,
  onPick,
}: Readonly<{
  effort: Effort | undefined;
  watchRpe: number | undefined;
  readOnly: boolean;
  onPick: (effort: Effort) => void;
}>) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={LABEL_ID}
      aria-describedby={watchRpe === undefined ? undefined : SOURCE_ID}
      data-slot="effort"
      className="flex flex-col gap-2 border-t border-hairline pt-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span id={LABEL_ID}>
          <Mono step="xs" className="text-muted">
            {/* The dot is drawn, never read aloud (#1126): "Effort,
                optional" (#1639 A9). */}
            {watchRpe === undefined ? (
              <Spoken shown="Effort · optional" said="Effort, optional" />
            ) : (
              "Effort"
            )}
          </Mono>
        </span>
        {watchRpe === undefined ? undefined : (
          <>
            <span aria-hidden="true">
              <Mono step="xs" className="text-muted">
                From your watch · rated {watchRpe} of 10
              </Mono>
            </span>
            <span id={SOURCE_ID} className="sr-only">
              From your watch, rated {watchRpe} of 10
            </span>
          </>
        )}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {effortSchema().options.map((option) => {
          const choose = (): void => {
            if (!readOnly) onPick(option);
          };
          return (
            // The seam's 44 on the chip (Round 21 ask 4), and the radio
            // itself as tall again over it, so the input axe measures is
            // the target too.
            <label
              key={option}
              className={`target-seam ${effortChipClass(effort === option, readOnly)}`}
            >
              <input
                type="radio"
                name="effort"
                value={option}
                checked={effort === option}
                // Read-only once logged, and still focusable: rule 07
                // bans `disabled`, and a receipt is for reading.
                aria-disabled={readOnly || undefined}
                onClick={choose}
                // React's own: a checked radio with no change handler is
                // one it calls uncontrolled. A change is a click as well,
                // and choosing twice is choosing once.
                onChange={choose}
                className={EFFORT_RADIO}
              />
              <Mono step="sm">{effortWords()[option]}</Mono>
            </label>
          );
        })}
      </div>
      <p className="m-0 text-small text-quiet">
        You run warmer the harder you go. Next time, the Call allows for it.
      </p>
    </div>
  );
}
