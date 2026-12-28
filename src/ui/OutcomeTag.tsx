import type { JSX } from "react";

import { Mono } from "./Mono";

/**
 * What a press came to, drawn beside its control: SAVED, NOT SAVED, COPIED.
 *
 * - For the eye only: the screen's one status region already says it (rule
 *   08).
 * - Never timed out: the caller clears it on the next press.
 * - Teal says it worked, so a failure is ink.
 */
export function OutcomeTag({
  children,
  isFailed = false,
}: Readonly<{
  children: string;
  isFailed?: boolean | undefined;
}>): JSX.Element {
  return (
    <Mono
      step="xs"
      isUnheard
      className={isFailed ? "text-ink" : "text-dialed-text"}
    >
      {children}
    </Mono>
  );
}
