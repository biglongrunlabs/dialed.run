import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import {
  Bracketed,
  PagerArrows,
  pagerKeys,
  ScrollRegion,
} from "../../../../ui";

import { PhotoCounter, PhotoSlot } from "./PhotoSlot";
import { DeletePhoto } from "./RetractEntry";
import type { DeletePhotoProps } from "./RetractEntry";

/**
 * The photos, one at a time, in a scroll-snapping row. The arrows and keys
 * move the row, and the row's own scroll moves the index back, so the two
 * never disagree. Absent with no photos.
 *
 * Its own file because `/kit` draws it too and must not reach D's screen.
 * `srcOf` is where a key is served: the app's photo route on D, the public
 * bucket's URL as it stands on `/kit`.
 */
const PAGER_LABELS = { previous: "Previous photo", next: "Next photo" };

/**
 * The row's item nearest its scroll position: the page being shown. The
 * row is the region; its photos are the list's items inside it.
 */
function nearestPage(row: HTMLElement): number {
  const offsets = [...row.querySelectorAll(":scope > ul > li")].map((item) =>
    item instanceof HTMLElement ? item.offsetLeft : Infinity,
  );
  const distances = offsets.map((left) => Math.abs(left - row.scrollLeft));
  return distances.indexOf(Math.min(...distances));
}

export function PhotoPager({
  photoKeys,
  beingChecked,
  sendingSrc,
  deletePhoto,
  onPhotoDeleted,
  onNoneLeft,
  srcOf = (key) => `/feed/photo/${key}`,
}: Readonly<{
  photoKeys: readonly string[];
  /**
   * Of those, the ones screening has not answered for, tagged
   * `[CHECKING]`: D's owner's only (Round 74 · 441).
   */
  beingChecked?: readonly string[] | undefined;
  /**
   * A photo not on the run yet, drawn last from the runner's own bytes:
   * it is sending, or it did not go. The row moves to it as it arrives,
   * and it has no delete, since there is nothing to delete.
   */
  sendingSrc?: string | undefined;
  deletePhoto: DeletePhotoProps["deletePhoto"] | undefined;
  /**
  Once an owner's photo is gone: D says so in its own region (#1633 A3).
  */
  onPhotoDeleted?: (() => void) | undefined;
  /**
   * Once the last photo is gone, and the pager with it: D puts focus on
   * its h1 (#1633 A3, owner 2026-12-08), as there is no photo to land on.
   */
  onNoneLeft?: (() => void) | undefined;
  srcOf?: (key: string) => string;
}>) {
  const [index, setIndex] = useState(0);
  const groupRef = useRef<HTMLDivElement>(null);
  // Set by a press or a key, so only a turn the runner asked for moves the
  // row: a swipe already has the row where it is.
  const isTurningRef = useRef(false);
  const count = photoKeys.length + (sendingSrc === undefined ? 0 : 1);
  const focusAfterDelete = useFocusAfterDelete(photoKeys, groupRef, onNoneLeft);

  function show(page: number): void {
    isTurningRef.current = true;
    setIndex(page);
  }

  /**
   * The shown photo's own ref brings it into view once, after the turn
   * has rendered. Instant, not smooth: the Motion Doctrine has no scroll
   * motion.
   */
  function scrollWhenShown(page: number) {
    return (item: HTMLLIElement | null): void => {
      if (item === null || page !== index || !isTurningRef.current) return;
      isTurningRef.current = false;
      item.scrollIntoView({ block: "nearest", inline: "start" });
    };
  }

  // ← and → wherever focus is inside the pager: on the arrows, or on an
  // owner's delete. A native listener, because the group is not a widget
  // of its own; its controls are the real buttons inside it.
  const onKey = pagerKeys(index, count, show);
  useEffect(() => {
    const group = groupRef.current;
    if (group === null) return;
    group.addEventListener("keydown", onKey);
    return () => {
      group.removeEventListener("keydown", onKey);
    };
  });

  // To the photo being sent, once, as it arrives: the runner may turn away
  // from it while it goes, and one deleted meanwhile must not pull them back.
  const arrivedRef = useRef<string>(undefined);
  useEffect(() => {
    if (sendingSrc === arrivedRef.current) return;
    arrivedRef.current = sendingSrc;
    if (sendingSrc === undefined) return;
    isTurningRef.current = true;
    setIndex(photoKeys.length);
  }, [sendingSrc, photoKeys.length]);

  if (count === 0) return;

  return (
    <div
      data-part="photo-pager"
      ref={groupRef}
      role="group"
      aria-label="Photos"
      className="relative"
    >
      {/* Over the shown photo's own box (560 tall at 4:5, centred), so
          the arrows sit inside its edges; only the arrows take a press.
          Before the row in Tab order: an owner's Delete on the last photo
          scrolls the row there when Tab reaches it, and Next leaves at
          the last page, so after the row Tab would never reach it. */}
      <div className="pointer-events-none absolute inset-y-0 left-1/2 z-10 aspect-4/5 -translate-x-1/2 *:pointer-events-auto">
        <PagerArrows
          index={index}
          count={count}
          onIndex={show}
          from="desk"
          labels={PAGER_LABELS}
        />
      </div>
      {/* A region a keyboard reaches (D-189, #694): with two photos the
          row scrolls, and a viewer who doesn't own the entry has nothing
          in it to press, so the row itself takes focus. Unnamed: the
          group names it, and "Photos" was heard twice (#1633 A23, owner
          2026-12-08). */}
      <ScrollRegion
        label={undefined}
        part="photo"
        onScroll={(event) => {
          setIndex(nearestPage(event.currentTarget));
        }}
        className="snap-x snap-mandatory overflow-x-auto"
      >
        <ul role="list" className="m-0 flex list-none gap-2 p-0">
          {photoKeys.map((key, page) => (
            <li key={key} ref={scrollWhenShown(page)} className={PAGE_CLASS}>
              <PhotoSlot
                src={srcOf(key)}
                // Each photo says its place, so a list item is not empty
                // (#1633 A23, owner 2026-12-08); the counter drawn on it
                // stays unheard.
                alt={`Photo ${String(page + 1)} of ${String(count)}`}
                shape="portrait"
                part="photo-slot"
                className={SLOT_CLASS}
                overlay={<PhotoCounter index={page} count={count} isListed />}
              >
                {deletePhoto === undefined ? undefined : (
                  <DeletePhoto
                    photoKey={key}
                    index={page}
                    deletePhoto={deletePhoto}
                    onDeleted={() => {
                      onPhotoDeleted?.();
                      focusAfterDelete(page);
                    }}
                  />
                )}
                {beingChecked?.includes(key) === true ? (
                  <CheckingTag />
                ) : undefined}
              </PhotoSlot>
            </li>
          ))}
          {sendingSrc === undefined ? undefined : (
            <li
              key={sendingSrc}
              ref={scrollWhenShown(photoKeys.length)}
              className={PAGE_CLASS}
            >
              <PhotoSlot
                src={sendingSrc}
                alt={`Photo ${String(count)} of ${String(count)}`}
                shape="portrait"
                part="photo-slot"
                className={SLOT_CLASS}
                overlay={
                  <PhotoCounter
                    index={photoKeys.length}
                    count={count}
                    isListed
                  />
                }
              />
            </li>
          )}
        </ul>
      </ScrollRegion>
    </div>
  );
}

const PAGE_CLASS =
  "w-full shrink-0 snap-start desk:flex desk:h-140 desk:justify-center desk:rounded-card desk:bg-photo";

const SLOT_CLASS = "w-full desk:h-full desk:w-auto";

/**
The runner's own mark that screening has not answered: the counter's pill, in the other corner.
*/
function CheckingTag() {
  return (
    <span
      data-part="photo-checking"
      className="absolute bottom-3 left-3 flex rounded-pill bg-ground px-2 py-1 text-ink"
    >
      <Bracketed step="xs">Checking</Bracketed>
    </span>
  );
}

/**
 * Moves focus once an owner's photo is gone, or it would fall to the page:
 * to the delete of the photo in its place, or the one before it. Held until
 * the page draws the photos again; with none left, the host is asked
 * (`onNoneLeft`).
 */
function useFocusAfterDelete(
  photoKeys: readonly string[],
  groupRef: RefObject<HTMLDivElement | null>,
  onNoneLeft: (() => void) | undefined,
): (page: number) => void {
  const landRef = useRef<() => void>(undefined);
  useEffect(() => {
    landRef.current?.();
    landRef.current = undefined;
  }, [photoKeys, groupRef]);
  return (page) => {
    landRef.current = () => {
      // Each photo's delete, in order; the arrows are not in the list.
      const deletes =
        groupRef.current?.querySelectorAll<HTMLButtonElement>(
          ":scope li button",
        ) ?? [];
      const target = deletes[Math.min(page, deletes.length - 1)];
      if (target === undefined) onNoneLeft?.();
      else target.focus();
    };
  };
}
