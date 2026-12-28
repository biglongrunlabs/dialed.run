import { useCallback, useState, type JSX, type ReactNode } from "react";

import { Mono, Spoken } from "../../../../ui";

/**
 * Where a posted photo sits, and what it shows while it loads or fails.
 * Loading, the slot holds the photo's ratio on `--photo`, so nothing jumps.
 * Failed, it is hatched with "Photo didn't load", and `overlay` hides with
 * the `img`.
 *
 * **A photo can fail before React is listening.** An error that lands
 * before hydration fires no `onError`, so on mount an element that has
 * finished with nothing to show has its `src` set again: the fetch re-runs
 * and its `error` reaches the handler.
 */
export type PhotoShape = "portrait" | "square";

// Whole strings, so the unknown-class lint and Tailwind both see them.
const SHAPE_CLASS: Readonly<Record<PhotoShape, string>> = {
  portrait: "aspect-4/5",
  square: "aspect-square",
};

export function PhotoSlot({
  src,
  alt = "",
  shape,
  overlay,
  children,
  className = "",
  part = "photo",
}: Readonly<{
  src: string;
  /**
   * What the photo says: nothing on a card, whose link already says the
   * run; its place in the pager, and that it failed.
   */
  alt?: string | undefined;
  shape: PhotoShape;
  /**
   * Drawn on the photo, and hidden while it has failed: the counter.
   */
  overlay?: ReactNode;
  /**
   * Drawn on the photo whether or not it loaded: the owner's delete.
   */
  children?: ReactNode;
  className?: string;
  /**
   * The slot's `data-part`: the boards' "photo" on the card, and
   * "photo-slot" in D's pager, whose row is already "photo".
   */
  part?: "photo" | "photo-slot";
}>): JSX.Element {
  const [isFailed, setFailed] = useState(false);
  // Once per element and source, not per render: asking again re-runs
  // the fetch.
  const askAgainIfFailedEarly = useCallback(
    (img: HTMLImageElement | null): void => {
      // `complete` with no width: the fetch ended before hydration, badly
      // (or, in a test DOM, never ran). Ask again, now that we listen.
      if (img === null || !img.complete || img.naturalWidth !== 0) return;
      img.setAttribute("src", src);
    },
    [src],
  );

  return (
    <span
      data-part={part}
      data-state={isFailed ? "failed" : "shown"}
      className={`relative block overflow-hidden rounded-card ${SHAPE_CLASS[shape]} ${
        isFailed ? "photo-hatch" : "bg-photo"
      } ${className}`}
    >
      <img
        ref={askAgainIfFailedEarly}
        src={src}
        alt={alt}
        hidden={isFailed}
        onError={() => {
          setFailed(true);
        }}
        className="size-full object-cover"
      />
      {isFailed ? (
        <>
          {/* Drawn, not said: a card's photo is decorative (`alt=""`), so
              a reader is not told about one they were never going to
              hear. */}
          <span
            aria-hidden="true"
            className="absolute bottom-3 left-3 text-muted"
          >
            <Mono step="xs">Photo didn&apos;t load</Mono>
          </span>
          {/* A photo that says itself says it failed, with its place: the
              img and its alt are hidden with it (#1633 A23, owner
              2026-12-08). */}
          {alt === "" ? undefined : (
            <span className="sr-only">{`${alt} didn't load`}</span>
          )}
        </>
      ) : (
        overlay
      )}
      {children}
    </span>
  );
}

/**
 * A photo's place among several, drawn "1 / 2" and said "Photo 1 of 2".
 * Absent for a lone photo. In a list of the photos (`isListed`) it is drawn
 * only, since each photo there says its own place.
 */
export function PhotoCounter({
  index,
  count,
  isListed = false,
}: Readonly<{
  index: number;
  count: number;
  isListed?: boolean | undefined;
}>): JSX.Element | undefined {
  if (count < 2) return;
  const place = String(index + 1);
  return (
    <span
      data-part="photo-counter"
      aria-hidden={isListed ? true : undefined}
      className="absolute right-3 bottom-3 rounded-pill bg-ground px-2 py-1 text-ink"
    >
      <Mono step="xs">
        {isListed ? (
          `${place} / ${String(count)}`
        ) : (
          <Spoken
            shown={`${place} / ${String(count)}`}
            said={`Photo ${place} of ${String(count)}`}
          />
        )}
      </Mono>
    </span>
  );
}
