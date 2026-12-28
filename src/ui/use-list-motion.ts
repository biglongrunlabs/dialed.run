import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { DURATION, EASING, shouldReduceMotion } from "./motion";

/**
 * Two list surfaces from design/motion.js: rows that stay reflow to where they
 * now are ("Closet filter"), and a row that leaves collapses its own height
 * ("Retire a garment"). Neither fades.
 *
 * One hook, because a filter does both at once: the reflow's "before" has to be
 * measured after the collapse has finished and before the removal commits.
 * Measured from any other frame, the survivors travel back and then forward.
 */

/**
 * Where an element was, in viewport coordinates.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * How far an element has to be pushed back to appear not to have moved.
 */
export interface Move {
  readonly node: Element;
  readonly dx: number;
  readonly dy: number;
}

/**
 * FLIP's "invert": the delta that puts each moved element back where it was,
 * to travel forward from. An element absent from the old layout is skipped,
 * since the doctrine allows no re-enter.
 */
export function movesBetween(
  before: ReadonlyMap<Element, Point>,
  after: ReadonlyMap<Element, Point>,
): Move[] {
  const moves: Move[] = [];
  for (const [node, to] of after) {
    const from = before.get(node);
    if (from === undefined) continue;
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (dx === 0 && dy === 0) continue;
    moves.push({ node, dx, dy });
  }
  return moves;
}

/**
 * What a reflowing row animates through. Under reduced motion it does not
 * travel: it dips in opacity and comes back, because it never left the list.
 *
 * **A travelling row goes under the rows that arrived** (`zIndex: -1`, which
 * is why the list must be `isolate`). A moving row is a layer of its own and
 * would otherwise paint over an arrival. Which of the two should show is a
 * guess, pending Design 433 (#1754).
 */
export function reflowFrames(
  move: Readonly<{ dx: number; dy: number }>,
  isReduced: boolean,
): Keyframe[] {
  if (isReduced) return [{ opacity: 0.35 }, { opacity: 1 }];
  return [
    { translate: `${String(move.dx)}px ${String(move.dy)}px`, zIndex: -1 },
    { translate: "0 0", zIndex: -1 },
  ];
}

export function reflowTiming(isReduced: boolean): KeyframeAnimationOptions {
  return isReduced
    ? { duration: DURATION.instant, easing: "linear" }
    : { duration: DURATION.move, easing: EASING.snap };
}

/**
 * Whether these two lists hold different rows, or the same in another order.
 * Compared by key, not array identity: the caller filters on every render, so
 * the array is always new and an effect keyed on it would reset its own timer
 * forever.
 */
export function hasDifferentKeys<TItem>(
  previous: readonly TItem[],
  next: readonly TItem[],
  keyOf: (item: TItem) => string,
): boolean {
  if (previous.length !== next.length) return true;
  // Mapped first, not indexed inside the comparison, which would need an
  // `undefined` guard the length check already rules out.
  const was = previous.map((item) => keyOf(item));
  return next.some((item, index) => was[index] !== keyOf(item));
}

/**
 * The keys in `shown` that `items` no longer has.
 */
export function departedKeys<TItem>(
  shown: readonly TItem[],
  items: readonly TItem[],
  keyOf: (item: TItem) => string,
): ReadonlySet<string> {
  const staying = new Set(items.map((item) => keyOf(item)));
  const gone = new Set<string>();
  for (const item of shown) {
    const key = keyOf(item);
    if (!staying.has(key)) gone.add(key);
  }
  return gone;
}

/**
 * The held order, with every row that still exists taken from `items`. A held
 * row is a position, not a snapshot: retiring a garment changes a flag and no
 * id, and a held copy would never show it.
 */
function refreshed<TItem>(
  held: readonly TItem[],
  items: readonly TItem[],
  keyOf: (item: TItem) => string,
): readonly TItem[] {
  const live = new Map(items.map((item) => [keyOf(item), item]));
  return held.map((item) => live.get(keyOf(item)) ?? item);
}

const NOTHING: ReadonlySet<string> = new Set<string>();

/**
 * The class every row wears, and the only children the hook measures. A list
 * may end in something that is not a row, such as the closet's Add cell, which
 * must not move of its own accord.
 */
export const ROW_CLASS = "collapsing-row";

function positionsOf(root: Element): Map<Element, Point> {
  const found = new Map<Element, Point>();
  for (const child of root.children) {
    if (!child.classList.contains(ROW_CLASS)) continue;
    const { x, y } = child.getBoundingClientRect();
    found.set(child, { x, y });
  }
  return found;
}

function play(moves: readonly Move[], isReduced: boolean): void {
  for (const move of moves) {
    // happy-dom has no Web Animations API, and a browser without
    // `animate` is one where the reflow is simply instant. Neither is a
    // reason to fail a filter toggle — law 5, degrade rather than fail.
    if (typeof move.node.animate !== "function") continue;
    move.node.animate(reflowFrames(move, isReduced), reflowTiming(isReduced));
  }
}

/**
 * Holds departing rows in the list long enough to collapse, then reflows what
 * is left. Driven by the rows' keys, not array identity (`hasDifferentKeys`).
 *
 * The caller renders `shown`, puts `listRef` on the element whose direct
 * children are the rows, and makes it `isolate` (see `reflowFrames`). Each row
 * wears `ROW_CLASS` and `data-leaving` from `leaving`, and is `inert` while it
 * leaves, since it folds below a tap target. A child without the class is
 * never measured and never moved.
 */
export function useListMotion<TItem>(
  items: readonly TItem[],
  keyOf: (item: TItem) => string,
): {
  shown: readonly TItem[];
  leaving: ReadonlySet<string>;
  listRef: RefObject<HTMLUListElement | null>;
} {
  // Three lists, and they are three different facts. `source` is the last
  // one the caller asked for, which is what says whether anything
  // changed; `held` is the order being rendered, which lags by one
  // collapse so a departing row keeps its place; `next` is what to show
  // once that collapse is over.
  const [source, setSource] = useState<readonly TItem[]>(items);
  const [next, setNext] = useState<readonly TItem[]>(items);
  const [held, setHeld] = useState<readonly TItem[]>(items);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(NOTHING);

  const listRef = useRef<HTMLUListElement | null>(null);
  // `last`: the layout this list last committed. `pending`: the layout an
  // armed move travels *from*, or none.
  const last = useRef<Map<Element, Point>>(new Map());
  const pending = useRef<ReadonlyMap<Element, Point> | undefined>(undefined);

  if (hasDifferentKeys(source, items, keyOf)) {
    setSource(items);
    setNext(items);
    const gone = departedKeys(held, items, keyOf);
    if (gone.size === 0) {
      // Nothing left, so nothing to hold: rows that arrived appear at
      // once and the rows around them travel. The baseline the reflow
      // needs is the layout still on screen as this render runs, which is
      // exactly what the last commit recorded.
      setHeld(items);
      setLeaving(NOTHING);
      pending.current = last.current;
    } else {
      setLeaving(gone);
    }
  }

  useEffect(() => {
    if (leaving.size === 0) return;
    const timer = globalThis.setTimeout(() => {
      // Measured here, between the collapse ending and the removal
      // committing, because this is the only frame where the layout is
      // the one the survivors are actually travelling from.
      const root = listRef.current;
      if (root !== null) pending.current = positionsOf(root);
      setHeld(next);
      setLeaving(NOTHING);
    }, DURATION.move);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [leaving, next]);

  // No dependency list: every commit refreshes the baseline, so a reflow
  // armed during render compares against the layout the viewer was looking at.
  useLayoutEffect(() => {
    const root = listRef.current;
    if (root === null) return;
    const after = positionsOf(root);
    const from = pending.current;
    pending.current = undefined;
    last.current = after;
    if (from === undefined) return;
    play(movesBetween(from, after), shouldReduceMotion());
  });

  // No `leaving.size === 0 ? items : …` in front: with nothing leaving, both
  // hold the same keys in the same order.
  const shown = refreshed(held, items, keyOf);

  return { shown, leaving, listRef };
}
