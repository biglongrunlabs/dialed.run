import type { JSX, ReactNode } from "react";

import { INK_PILL } from "./form";
import { focusSheetHeading } from "./Sheet";

/**
 * A sheet's receipt, swapped in place of its form: what happens next, then
 * Done. The caller swaps the sheet's own `kicker` and `label` along with this
 * body. The heading takes focus as the receipt mounts, so the swap is read
 * out.
 *
 * Done is the ink pill, since a receipt is not a step of the product flow
 * (R58·306).
 */
export function SheetReceipt({
  part,
  children,
  onDone,
}: Readonly<{
  /**
  The receipt's `data-part`, which tests find it by.
  */
  part: string;
  /**
  What happens next: a sentence, and anything after it.
  */
  children: ReactNode;
  onDone: () => void;
}>): JSX.Element {
  return (
    <div
      data-part={part}
      ref={focusSheetHeading}
      className="flex flex-col gap-4"
    >
      {children}
      <button type="button" onClick={onDone} className={`target ${INK_PILL}`}>
        Done
      </button>
    </div>
  );
}
