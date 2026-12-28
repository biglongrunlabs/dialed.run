import type { ReactNode } from "react";

import { Icon, Mono, INK_HOVER_CLASS, Spoken } from "../../../../ui";
import { chipLabel } from "../chips";
import type { Chip } from "../chips";
import { useIsAtDesk } from "../../kit-push";

/**
 * One chip: a toggle whose ✕ is decorative, because `aria-pressed` already says
 * it is chosen.
 *
 * Drawn at 32, hit at 44: `target-seam` reaches six pixels past `h-8` above and
 * below, where `target` would pad the box itself to 44.
 *
 * Read-only, a chosen chip keeps its ink and loses its ✕: the ✕ offers to
 * un-choose, and a receipt makes no offers.
 */
export function ChipToggle({
  pressed,
  readOnly,
  onToggle,
  children,
}: Readonly<{
  pressed: boolean;
  readOnly: boolean;
  onToggle: () => void;
  children: ReactNode;
}>) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      // Read-only once logged, and still focusable: rule 07 bans
      // `disabled`, and a receipt is for reading.
      aria-disabled={readOnly || undefined}
      onClick={() => {
        if (!readOnly) onToggle();
      }}
      className={
        pressed
          ? `target-seam flex h-8 items-center gap-1 rounded-pill border border-ink bg-ink px-3 text-ground ${INK_HOVER_CLASS}`
          : "target-seam flex h-8 items-center gap-1 rounded-pill border border-hairline px-3 text-quiet"
      }
    >
      <Mono step="sm">{children}</Mono>
      {pressed && !readOnly ? <Icon name="close" size={12} /> : undefined}
    </button>
  );
}

/**
 * The chips' group. The 12px row gap is what makes two rows' 44px targets meet
 * at the seam rather than overlap.
 */
export function ChipRow({
  slot,
  children,
}: Readonly<{ slot?: string | undefined; children: ReactNode }>) {
  return (
    <div data-slot={slot} className="flex flex-wrap gap-x-2 gap-y-3">
      {children}
    </div>
  );
}

/**
 * A3's "Anything specific?" row: the chips `suggestChips` chose, then MORE,
 * which opens A3b. A chip is pressed when the answer already holds it, so a
 * choice made in A3b shows here too.
 *
 * A read-only row has no MORE at all, rather than one that does nothing.
 */
export function VerdictChips({
  chips,
  chosenFlags,
  chosenTags,
  readOnly,
  onToggle,
  onMore,
}: Readonly<{
  chips: readonly Chip[];
  chosenFlags: Readonly<Record<string, string>>;
  chosenTags: ReadonlySet<string>;
  readOnly: boolean;
  onToggle: (chip: Chip, isPressed: boolean) => void;
  onMore: () => void;
}>) {
  // What MORE does at this width, said before it is pressed: A3b's sheet
  // below the desk, a push at it (Round 54 · 164.3).
  const opens = useIsAtDesk() ? undefined : "dialog";
  return (
    <div className="flex flex-col gap-3">
      <h2>
        <Mono step="xs">
          {/* Drawn with its dot, said with a comma (#1639 A9). */}
          <Spoken
            shown="Anything specific? · optional"
            said="Anything specific?, optional"
          />
        </Mono>
      </h2>
      {/* The name design's board gives this region, so the conformance
          run can diff the two directly. */}
      <ChipRow slot="flag-chips">
        {chips.map((chip) => {
          const isPressed =
            chip.kind === "flag"
              ? chosenFlags[chip.itemId] === chip.flag
              : chosenTags.has(chip.tag);
          return (
            <ChipToggle
              // The chip itself is its identity: two chips alike in every
              // field are the same chip.
              key={JSON.stringify(chip)}
              pressed={isPressed}
              readOnly={readOnly}
              onToggle={() => {
                onToggle(chip, isPressed);
              }}
            >
              {chipLabel(chip)}
            </ChipToggle>
          );
        })}
        {readOnly ? undefined : (
          <button
            type="button"
            data-slot="flag-more"
            aria-haspopup={opens}
            // As drawn first, then the title of what it opens.
            aria-label="More, anything specific"
            onClick={onMore}
            className="target-seam flex h-8 items-center rounded-pill border border-hairline px-3 font-semibold text-cold-text"
          >
            <Mono step="sm">
              More <span aria-hidden="true">&rsaquo;</span>
            </Mono>
          </button>
        )}
      </ChipRow>
    </div>
  );
}
