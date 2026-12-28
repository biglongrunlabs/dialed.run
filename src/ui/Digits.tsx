import { useEffect, useState } from "react";
import type { JSX } from "react";

import { DURATION } from "./motion";

type Roll = "up" | "down";

/**
 * Down only when the value went down; unmoved answers `up`.
 */
export function rollFrom(previous: number, next: number): Roll {
  return next < previous ? "down" : "up";
}

/**
 * Written out, not built as `digit-in-${roll}`: Tailwind finds class names by
 * scanning source text, and drops an unknown one in silence.
 */
const ROLL_CLASS: Readonly<
  Record<Roll, { arriving: string; leaving: string }>
> = {
  up: { arriving: "digit-in-up", leaving: "digit-out-up" },
  down: { arriving: "digit-in-down", leaving: "digit-out-down" },
};

const SLOT = "digit-slot";

/**
 * A count that rolls when it changes: the old value leaves one edge of its
 * slot as the new one arrives, the other way round when it goes down.
 *
 * Render it inside a `Mono`: in a proportional face the slot resizes and the
 * roll jitters. The leaving value is `aria-hidden`, since only one of the two
 * is the count.
 */
export function Digits({
  value,
  className,
}: Readonly<{
  value: number;
  className?: string | undefined;
}>): JSX.Element {
  const [seen, setSeen] = useState(value);
  const [leaving, setLeaving] = useState<number | undefined>();

  // Derived during render rather than in an effect, so the arriving digit
  // carries its animation on the frame it first paints. An effect would
  // show the new number in place and roll it afterwards, which reads as
  // the value changing twice.
  if (seen !== value) {
    setSeen(value);
    setLeaving(seen);
  }

  // Dropped on a timer, not on `animationend`, which never fires where the
  // animation did not run; the old value would then stay under the new one for
  // good (law 5).
  useEffect(() => {
    if (leaving === undefined) return;
    const timer = globalThis.setTimeout(() => {
      setLeaving(undefined);
    }, DURATION.quick);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [leaving]);

  // `?? value`: a still digit answers "up", and that is not used below.
  const roll = ROLL_CLASS[rollFrom(leaving ?? value, value)];

  return (
    <span className={className === undefined ? SLOT : `${SLOT} ${className}`}>
      {leaving === undefined ? undefined : (
        <span aria-hidden="true" className={`digit-leaving ${roll.leaving}`}>
          {String(leaving)}
        </span>
      )}
      {/* Keyed by the value so a second change restarts the animation:
          re-applying a class name a node already carries does not. */}
      <span
        key={String(value)}
        className={leaving === undefined ? "" : roll.arriving}
      >
        {String(value)}
      </span>
    </span>
  );
}
