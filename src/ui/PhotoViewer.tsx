import { useEffect, useRef, useState } from "react";
import type { JSX, UIEvent } from "react";

import { counted } from "../lib/counted";
import { SECONDARY_PILL } from "./form";
import { Icon } from "./icons";
import { Mono } from "./Mono";
import { PagerArrows, pagerKeys } from "./PagerArrows";
import { ScrollRegion } from "./ScrollRegion";

export interface ViewedPhoto {
  src: string;
  alt: string;
}

/**
 * The full photo, opened from a thumbnail: the whole screen on a phone, a
 * centred panel over the scrim from 720. The row is a `ScrollRegion`, so a
 * keyboard and a screen reader's swipe reach it.
 *
 * A native `<dialog>` opened with `showModal()`, so Esc and a phone's system
 * back both close it and no history entry is needed. Every close reports
 * through `onClose`. The host mounts it only while open, and puts focus back.
 *
 * Remove has no confirm: nothing is saved until the entry is. The host closes
 * the viewer and moves focus.
 *
 * It does not animate: the Motion Doctrine has no photo viewer, and rules out
 * a photo flying from its thumbnail.
 */
export function PhotoViewer({
  photos,
  openAt,
  onClose,
  onRemove,
}: Readonly<{
  photos: readonly ViewedPhoto[];
  openAt: number;
  onClose: () => void;
  onRemove: (index: number) => void;
}>): JSX.Element {
  const modalRef = useModal();
  const pager = usePager(photos.length, openAt);

  return (
    <dialog
      ref={modalRef}
      aria-label={counterWords(pager.index, photos.length)}
      data-slot="photo-viewer"
      onClose={onClose}
      onKeyDown={pagerKeys(pager.index, photos.length, pager.go)}
      className={VIEWER_CLASS}
    >
      <div
        data-part="viewer-head"
        className="flex h-14 shrink-0 items-center justify-between px-5"
      >
        <Mono step="xs" className="text-muted">
          {counterWords(pager.index, photos.length)}
        </Mono>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="target -mr-3 inline-flex w-11 cursor-pointer items-center justify-center border-none bg-transparent p-0 text-ink"
        >
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <ScrollRegion
          label={counted(photos.length, "photo", "photos")}
          part="viewer-photos"
          ref={pager.rowRef}
          onScroll={pager.onScroll}
          className="flex min-h-0 w-full snap-x snap-mandatory overflow-x-auto"
        >
          <ul role="list" className="m-0 flex w-full list-none p-0">
            {photos.map((photo, index) => (
              <li
                key={photo.src}
                aria-hidden={index === pager.index ? undefined : true}
                className="flex w-full shrink-0 snap-start items-center justify-center bg-tint"
              >
                <img src={photo.src} alt={photo.alt} className={PHOTO_CLASS} />
              </li>
            ))}
          </ul>
        </ScrollRegion>
        <PagerArrows
          index={pager.index}
          count={photos.length}
          onIndex={pager.go}
          from="wide"
          labels={ARROW_LABELS}
        />
      </div>
      <div data-part="viewer-foot" className="flex shrink-0 flex-col p-5">
        <button
          type="button"
          onClick={() => {
            onRemove(pager.index);
          }}
          className={`target ${SECONDARY_PILL}`}
        >
          Remove photo
        </button>
      </div>
    </dialog>
  );
}

/**
 * Full screen on a phone, so the dialog's own default size caps are lifted;
 * from `wide` a centred panel as tall as its photo, up to `--sheet-cap`. In
 * dark its edge steps up to `--hairline-2`, where `shadow-lift` draws nothing.
 */
const VIEWER_CLASS =
  "fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none flex-col border-none bg-ground p-0 text-ink backdrop:bg-scrim/60 wide:m-auto wide:h-fit wide:max-h-[var(--sheet-cap)] wide:max-w-column wide:overflow-hidden wide:rounded-sheet wide:ground-drawer wide:dark:border-hairline-2 wide:shadow-lift";

/**
 * The photo at its own ratio. On a phone it fills what the head and foot
 * leave. At width, the panel is as tall as the photo, so the photo carries
 * the cap: `--sheet-cap` less the 56 head and the foot's 88.
 */
const PHOTO_CLASS =
  "max-h-full max-w-full object-contain wide:max-h-[calc(var(--sheet-cap)-9rem)]";

const ARROW_LABELS = { previous: "Previous photo", next: "Next photo" };

/**
"Photo 1 of 2": the head's line and the dialog's name.
*/
function counterWords(index: number, count: number): string {
  return `Photo ${String(index + 1)} of ${String(count)}`;
}

/**
 * The dialog, opened modal on mount. The host mounts the viewer only
 * while it is open, so there is no `open` prop to follow.
 */
function useModal(): (node: HTMLDialogElement | null) => void {
  // The element is held in state, so the effect below follows it: it runs
  // once with nothing, then once with the dialog.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>();
  useEffect(() => {
    dialog?.showModal();
  }, [dialog]);
  return setDialog;
}

/**
 * Which photo is shown, and the row that shows it.
 *
 * The index is the truth. An arrow or a key sets it and scrolls the row
 * to match, at once, since scroll-driven motion is on the NEVER list. A
 * swipe scrolls the row, and the row's position sets the index.
 */
function usePager(
  count: number,
  openAt: number,
): {
  index: number;
  rowRef: (node: HTMLDivElement | null) => void;
  go: (index: number) => void;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
} {
  const [index, setIndex] = useState(() => clamp(openAt, count));
  // The row is held in state, so the scroll below follows it: it runs once
  // with no row, then once with the row.
  const [row, setRow] = useState<HTMLDivElement | null>();
  // The photo it opened on, held so the scroll below runs on open only:
  // from then on the row follows `go` and the thumb.
  const opened = useRef(index);

  useEffect(() => {
    scrollRow(row, opened.current);
  }, [row]);

  return {
    index,
    rowRef: setRow,
    go(target) {
      const next = clamp(target, count);
      setIndex(next);
      scrollRow(row, next);
    },
    onScroll(event) {
      const shown = event.currentTarget;
      if (shown.clientWidth === 0) return;
      setIndex(clamp(Math.round(shown.scrollLeft / shown.clientWidth), count));
    },
  };
}

function scrollRow(
  row: HTMLDivElement | null | undefined,
  index: number,
): void {
  if (!row) return;
  row.scrollLeft = index * row.clientWidth;
}

function clamp(index: number, count: number): number {
  return Math.min(Math.max(index, 0), count - 1);
}
