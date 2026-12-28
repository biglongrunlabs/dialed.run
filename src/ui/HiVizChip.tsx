import type { JSX, ReactNode } from "react";

import { Mono } from "./Mono";

/**
 * Hi-viz cannot be text on a light page, so the words sit on an ink chip
 * (`data-ground="ink"`), where `--hiviz-text` is hi-viz. A dark page needs no
 * chip, so there it draws no fill and takes no room.
 */
const HIVIZ_CHIP_CLASS =
  "bg-ground px-2 py-1 text-hiviz-text dark:bg-transparent dark:p-0";

export function HiVizChip({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <span data-part="hiviz-chip" data-ground="ink" className={HIVIZ_CHIP_CLASS}>
      <Mono step="xs">{children}</Mono>
    </span>
  );
}
