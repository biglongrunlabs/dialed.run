import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { DURATION } from "./motion";
import type { PhotoStep } from "./photo-step";
import { Sheet } from "./Sheet";
import { useReturnFocus } from "./use-return-focus";

/**
 * A picked photo on its way through W3's blur, in its sheet, for every screen
 * that takes one: the closet's F, Edit and Y, and the feed's A2.
 *
 * Every photo passes through the step the route hands in (R-102): `onReady`
 * gets the bytes the step hands back, never the picked file. The file and its
 * step are held together, so a held file always has the step that opened for
 * it. One at a time.
 */
export function usePhotoPick({
  renderPhotoStep,
  onReady,
  note,
}: {
  renderPhotoStep: PhotoStep;
  onReady: (file: File) => void;
  /**
  The step's note, above Use this photo (`PhotoStep`).
  */
  note?: string | undefined;
}): {
  /**
  True while the step holds a file, so the well can say it is busy.
  */
  stepping: boolean;
  pick: (file: File) => void;
  step: (announce: (sentence: string) => void) => ReactNode;
  /**
   * For the well's `inputRef`: when the step closes — Use this photo,
   * Cancel or Esc — focus goes back to the well it was opened from.
   */
  wellRef: (node: HTMLElement | null) => void;
} {
  const [pending, setPending] = useState<
    { file: File; step: PhotoStep; open: boolean } | undefined
  >();
  const returnFocus = useReturnFocus();
  const isOpen = pending?.open === true;

  /**
   * A closed step stays in the sheet while the sheet travels out, so it
   * leaves with its content rather than as an empty panel, and lets go of
   * the file once the exit is over (`quick`, the sheet's way out). A new
   * pick in that time replaces it, and this timer with it.
   */
  useEffect(() => {
    if (pending?.open !== false) return;
    const timer = globalThis.setTimeout(() => {
      setPending(undefined);
    }, DURATION.quick);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [pending]);

  /**
   * Closes the step, whichever way. It can run twice, since the sheet reports
   * its own close after Use this photo or Cancel. So what the step said is
   * cleared only while it is open: the second report must not clear what the
   * screen has said about the photo since.
   */
  function close(announce: (sentence: string) => void): void {
    if (isOpen) announce("");
    setPending((held) => held && { ...held, open: false });
    returnFocus.restore();
  }

  return {
    stepping: isOpen,
    wellRef: returnFocus.ref,
    pick: (file) => {
      setPending({ file, step: renderPhotoStep, open: true });
    },
    // Kept mounted, so the sheet can travel out as well as in.
    step: (announce) => (
      <Sheet
        open={isOpen}
        onClose={() => {
          close(announce);
        }}
        label={PHOTO_STEP_LABEL}
      >
        {pending?.step(
          pending.file,
          (ready) => {
            close(announce);
            onReady(ready);
          },
          announce,
          () => {
            close(announce);
          },
          note,
        )}
      </Sheet>
    ),
  };
}

/**
 * The sheet's name, which is W3's head (round 28 #5): what a screen
 * reader hears as the dialog opens, before focus lands on the heading.
 */
export const PHOTO_STEP_LABEL = "Check the blur";

/**
 * The kicker when taking a photo off fails, shared by the closet and the feed.
 * Normal case: the band's CSS does the capitals, and the status line reads
 * this too.
 */
export const PHOTO_STILL_ON = "Photo not removed";
