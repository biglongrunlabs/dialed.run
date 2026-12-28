import type { JSX, ReactNode, Ref, UIEventHandler } from "react";

/**
 * A row that scrolls, as a labelled region a keyboard can reach: a scroller
 * with nothing focusable in it is out of a keyboard's reach, so it takes focus
 * itself. `eslint.config.js` lets the `region` role do so.
 *
 * A list goes inside as a list. The ring is drawn inside the edge, since
 * panels clip what overflows; the padding and its negative margin make room
 * for it without moving the content, and the snap edge takes the same 4.
 *
 * It is a target, so never shorter than 44, even before a photo has loaded.
 */
export function ScrollRegion({
  label,
  part,
  className,
  onScroll,
  ref,
  children,
}: Readonly<{
  /**
  The region's name, what a screen reader hears on it: what it holds, and
  how many ("3 photos"). None when a group around it already names it.
  */
  label: string | undefined;
  /**
  Its `data-part`, how its owner's tests and specs find it.
  */
  part: string;
  /**
  The owner's layout and scrolling: `overflow-x-auto`, snapping and size.
  */
  className: string;
  onScroll?: UIEventHandler<HTMLDivElement> | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-part={part}
      onScroll={onScroll}
      className={`${RING_CLASS} ${className}`}
    >
      {children}
    </div>
  );
}

const RING_CLASS =
  "-m-1 min-h-11 scroll-p-1 rounded-card p-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink";
