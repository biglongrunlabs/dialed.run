import type { JSX } from "react";

import { Mono, Spoken } from "../../../ui";
import { removalDueSaid } from "../rules/contracts";

/**
 * The TAKE IT DOWN Act's 48 hours at a Desk row's head: hi-viz text while they
 * run, a filled hi-viz tag once they are out. Uppercase in CSS, so what is
 * said stays in normal case. Said "due in 31 hours", because "31H" is read as
 * a letter (#1124).
 */
export function DueClock({
  due,
  dueAt,
  asOf,
}: Readonly<{ due: string; dueAt: number; asOf: number }>): JSX.Element {
  const said = <Spoken shown={due} said={removalDueSaid(dueAt, asOf)} />;
  // Due this very second counts as out.
  return dueAt <= asOf ? (
    <Mono
      step="xs"
      className="bg-hi-viz px-2 py-1 font-semibold text-accent-ink"
    >
      {said}
    </Mono>
  ) : (
    <Mono step="xs" className="font-semibold text-hiviz-text">
      {said}
    </Mono>
  );
}
