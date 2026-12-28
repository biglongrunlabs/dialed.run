import type { ReactNode } from "react";

import { Mono, type MonoStep } from "./Mono";

/**
 * Bracket notation for bounded, measured values: [38–46°], [8 OF 9],
 * [UNTESTED]. Never a garment name, username or prose. Brackets inherit the
 * text colour; the pink ones are `Wordmark`'s.
 *
 * Pass normal case: `Mono` draws the capitals in CSS, and a screen reader may
 * spell out a word typed in capitals. Only `xs` and `sm` are uppercase, so a
 * word at `md` or `lg` keeps the caller's casing.
 *
 * The brackets are drawn, not said (D-150): readers that speak them say "left
 * bracket" around the value. A tag that needs a fuller spoken sentence hides
 * the whole bracket and says it in `sr-only`, as `UnderReview` does.
 *
 * `isBare` draws the brackets for a value already inside a `Mono`; `step` and
 * `className` are then not read.
 */
export function Bracketed({
  step,
  children,
  className,
  isBare = false,
}: Readonly<{
  step?: MonoStep | undefined;
  children: ReactNode;
  className?: string | undefined;
  isBare?: boolean | undefined;
}>) {
  const drawn = (
    <>
      <span aria-hidden="true">[</span>
      {children}
      <span aria-hidden="true">]</span>
    </>
  );
  if (isBare) return drawn;
  return (
    <Mono step={step} className={className}>
      {drawn}
    </Mono>
  );
}
