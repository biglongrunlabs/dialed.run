import { useEffect } from "react";

import {
  ControlFailureBand,
  Digits,
  inFlight,
  Mono,
  PendingLabel,
} from "../../../../ui";
import { useUsefulReaction } from "./useful-reaction";
import type { UsefulReactionInput } from "./useful-reaction";

/**
 * Useful, on the E1 card and on D. The count changes only once the server
 * answers, and a failure is the control band directly under it.
 *
 * Its one sentence goes to the screen's single status region through
 * `onStatus`: a feed of cards is still one screen with one region
 * (Accessibility Contract rule 08).
 *
 * Every press asks the server, whose refusal of an unconfirmed address opens
 * the root's confirm sheet (D-113), so the button is never dimmed.
 *
 * The accessible name starts with the drawn words, count included, then says
 * whose run: a name that starts any other way fails WCAG 2.5.3 for a speech
 * user.
 */
export function UsefulButton({
  onStatus,
  whose,
  ...reaction
}: Readonly<
  UsefulReactionInput & {
    onStatus: (status: string) => void;
    /**
    Whose run, said after the drawn words ("@trail_7's run"): a card in a
    list needs it, a screen about one entry does not.
    */
    whose?: string | undefined;
  }
>) {
  const { useful, markUseful } = useUsefulReaction(reaction);
  const { status } = markUseful;
  useEffect(() => {
    onStatus(status);
  }, [status, onStatus]);

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        data-part="reactions"
        aria-pressed={useful.reacted}
        // A label rather than sr-only text inside, so the drawn words stay
        // the only text on screen and a rolling count's leaving digit is
        // never in the name; dropped while pending, when the name is the
        // drawn `[ Noting ]`.
        aria-label={
          markUseful.pending ? undefined : usefulName(useful.count, whose)
        }
        {...inFlight(markUseful.pending)}
        onClick={() => {
          void markUseful.run(!useful.reacted);
        }}
        // R55·205: the 44 target grows into the post's padding and the gap
        // above, so the drawn words keep the card's rhythm.
        className={`target -my-3 flex cursor-pointer items-center self-start border-none bg-transparent p-0 ${
          useful.reacted ? "font-semibold text-cold-text" : "text-quiet"
        }`}
      >
        <Mono step="sm">
          {/* Flush to the card's left edge, so "[ Noting ]" starts where
              the heart does rather than centring under it (E1-07, N2-09). */}
          <PendingLabel
            align="start"
            pending={markUseful.pending}
            pendingLabel="Noting"
            label={
              <span className="flex gap-1">
                {/* One glyph, filled or outlined: Plex Mono has neither heart,
                    and the fallback faces draw "♡" smaller than "♥". */}
                <span
                  aria-hidden="true"
                  className={useful.reacted ? undefined : HEART_OUTLINE_CLASS}
                >
                  ♥
                </span>
                {useful.count === 0 ? undefined : (
                  <Digits value={useful.count} />
                )}
                {/* The gap draws the space; this one is for the text. A
                    flex container does not render it, but without it the
                    button's text is "11Useful", one word, and not in the
                    name "11 Useful, …" (axe's label-content-name-mismatch). */}{" "}
                <span>Useful</span>
              </span>
            }
          />
        </Mono>
      </button>
      {/* Under the control, never beside it: too narrow there (§4a). */}
      <ControlFailureBand
        failure={markUseful.failure}
        onRetry={markUseful.retry}
        retryRef={markUseful.retryRef}
      />
    </div>
  );
}

const HEART_OUTLINE_CLASS =
  "[-webkit-text-fill-color:transparent] [-webkit-text-stroke:1px_currentColor]";

function usefulName(count: number, whose: string | undefined): string {
  const drawn = count === 0 ? "Useful" : `${String(count)} Useful`;
  return whose === undefined ? drawn : `${drawn}, ${whose}`;
}
