import { useState } from "react";
import type { ComponentProps, JSX, ReactNode } from "react";

import { focusOnMount, Mono, SECONDARY_PILL } from "../../../ui";
import { NamePieces } from "./NamePieces";

const SECONDARY_CLASS = `target ${SECONDARY_PILL}`;

/**
 * P2.5, led by bulk paste: the paste box and its drafts, then "Add by
 * hand", then the step's one way on.
 *
 * - The step always shows. With nothing to name there is no "Add by
 *   hand", and nothing in its place.
 * - Skip reads "Next" once a draft exists. **Never a gate** (rule 04): it
 *   is live from the start, and the step can be left while drafts read.
 *
 * The paste is handed in as `bulk`, which reports its draft count as it
 * changes: it is the closet's, and onboarding reaches no other module's
 * component.
 */
export function PasteFirst({
  bulk,
  initialDrafts,
  naming,
  onDone,
}: Readonly<{
  bulk: (onDrafts: (count: number) => void) => ReactNode;
  /**
  The drafts the page loaded with, so Next shows from the first paint.
  */
  initialDrafts: number;
  naming: ComponentProps<typeof NamePieces>;
  /**
  Skip and Next both land on P3 (rule 06).
  */
  onDone: () => void;
}>): JSX.Element {
  const [drafts, setDrafts] = useState(initialDrafts);
  const hasNaming = naming.offer.items.length > 0;
  return (
    <div className="flex flex-col gap-6">
      {bulk(setDrafts)}
      {hasNaming && <ByHand naming={naming} />}
      <button type="button" className={SECONDARY_CLASS} onClick={onDone}>
        {drafts > 0 ? "Next" : "Skip for now"}
      </button>
    </div>
  );
}

/**
 * "Add by hand", which gives way to the naming list under OR NAME THEM
 * and hands focus to its first control.
 */
function ByHand({
  naming,
}: Readonly<{ naming: ComponentProps<typeof NamePieces> }>): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  if (!isOpen) {
    return (
      <button
        type="button"
        className={SECONDARY_CLASS}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Add by hand
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {/* A heading, so moving by heading reaches the second way in. */}
      <h2 className="m-0">
        <Mono step="xs">Or name them</Mono>
      </h2>
      <NamePieces {...naming} firstRef={focusOnMount} />
    </div>
  );
}
