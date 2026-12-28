import { useEffect, useRef } from "react";
import type { JSX, ReactNode, RefObject } from "react";

import { Icon } from "./icons";
import { Mono } from "./Mono";

/**
 * A sheet on the native <dialog>: up from the bottom edge on the phone, and
 * from `wide` up a 390 drawer at the right over a page that stays visible and
 * inert (R54·164.1). Every way of closing reports through onClose.
 *
 * It owns its heading: `label` is both the accessible name and the visible
 * title, so a caller never writes the sheet's h2.
 *
 * A long sheet is capped and scrolls inside, with its header and `SheetFooter`
 * pinned. Both are `sticky` in the one scroll box rather than three boxes, so
 * a `<form>` can wrap the body and its footer.
 *
 * `isModal={false}` opens it with `show()`, for a pane beside a page that
 * stays live (the Desk's detail).
 *
 * Place it with `inset-x-0` or `right-6`, never `left-1/2 -translate-x-1/2`:
 * Tailwind v4 compiles that into the `translate` property, which
 * `sheet-motion` animates.
 */
export function Sheet({
  open,
  onClose,
  label,
  titleKind = "text",
  kicker,
  isLocked = false,
  isDoneOnly = false,
  isModal = true,
  children,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  /**
  The sheet's title: its TYPE.title heading and its accessible name.
  */
  label: string;
  /**
   * What the title is (R57·251): words in TYPE.title, or a code, a
   * measured value, in MONO.lg. A kind and not a style, so a sheet's
   * heading still has one face per kind of name.
   */
  titleKind?: SheetTitleKind | undefined;
  /**
  A MONO line over the title: a receipt's "Report sent".
  */
  kicker?: string | undefined;
  /**
   * While true, Esc and the ✕ do not close it: the sheet is mid-way
   * through work that has to end where it can be told (round 45 #103's
   * release). The ✕ stays, drawn as unavailable, since it comes back.
   */
  isLocked?: boolean | undefined;
  /**
   * For a sheet whose own Done is the only way out (R30·6d's shown-once
   * token): it draws no ✕, and Esc does not close it (#2148).
   */
  isDoneOnly?: boolean | undefined;
  /**
  False for a pane the page beside it stays usable with (R55·202).
  */
  isModal?: boolean | undefined;
  children: ReactNode;
}>) {
  const { dialogRef, closeRef } = useSheetDialog(open, isModal);
  const isHeld = isLocked || isDoneOnly;

  return (
    <dialog
      ref={(node) => {
        dialogRef.current = node ?? undefined;
      }}
      aria-label={label}
      onCancel={(event) => {
        if (isHeld) event.preventDefault();
      }}
      onKeyDown={(event) => {
        // A modal's Escape is the platform's cancel; a dialog opened with
        // `show()` has none, so its Escape is this.
        if (!isModal && !isHeld && event.key === "Escape") {
          event.currentTarget.close();
        }
      }}

      onScroll={(event) => {
        const box = event.currentTarget;
        box.dataset.scrolled = String(box.scrollTop > 0);
      }}
      onClose={() => {
        unstack();
        onClose();
      }}
      data-slot="sheet"
      className={SHEET_CLASS}
    >
      <SheetHeader
        label={label}
        titleKind={titleKind}
        kicker={kicker}
        close={
          isDoneOnly ? undefined : (
            <CloseButton
              isLocked={isLocked}
              onClose={() => {
                if (!isLocked) closeRef.current();
              }}
            />
          )
        }
      />
      <div className="flex flex-col px-6 pb-6 has-[[data-part=sheet-footer]]:pb-0">
        {children}
      </div>
    </dialog>
  );
}

/**
 * Opens and shuts the dialog to match `open`, and marks a stacked pair. The
 * ✕'s close is made here, where the dialog is known to exist, so no press
 * needs a null check.
 */
function useSheetDialog(
  isOpen: boolean,
  isModal: boolean,
): {
  dialogRef: RefObject<HTMLDialogElement | undefined>;
  closeRef: RefObject<() => void>;
} {
  const dialogRef = useRef<HTMLDialogElement | undefined>(undefined);
  const closeRef = useRef<() => void>(notYetOpen);
  useEffect(() => {
    const dialog = dialogRef.current;
    // Equivalent mutant: React attaches refs before it runs effects, and
    // this effect has no cleanup that could run after a detach, so the ref
    // is always populated here. The check is the compiler's — the ref type
    // includes undefined — not the runtime's.
    // Stryker disable next-line ConditionalExpression
    if (!dialog) return;
    closeRef.current = () => {
      dialog.close();
    };
    if (isOpen && !dialog.open) {
      if (!isModal) {
        dialog.show();
        return;
      }
      const under = openSheetBelow();
      dialog.showModal();
      if (under !== undefined) stack(dialog, under);
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen, isModal]);
  return { dialogRef, closeRef };
}

/**
 * The ✕'s close before the dialog has mounted, which no press can reach.
 */
function notYetOpen(): void {
  // Nothing is open to close.
}

type SheetTitleKind = "text" | "code";

/**
 * Each kind's face: TYPE.title for words; MONO.lg for a code, as
 * CodePane draws one (mixed case at `lg`, so a code keeps its own).
 */
const TITLE_CLASS: Readonly<Record<SheetTitleKind, string>> = {
  text: "m-0 font-display text-title",
  code: "m-0 font-mono text-mono-lg",
};

/**
 * The pinned head: the kicker, if any, over the title, and the ✕ in its
 * own 44 column. The hairline under it is transparent until the sheet has
 * scrolled, so a sheet that fits shows no line.
 *
 * The title is focusable from script (`tabIndex={-1}`) so a receipt, which
 * swaps the sheet's content and its title, can send focus here and have
 * the swap read out.
 */
function SheetHeader({
  label,
  titleKind,
  kicker,
  close,
}: Readonly<{
  label: string;
  titleKind: SheetTitleKind;
  kicker: string | undefined;
  /**
  The ✕, or nothing in a sheet only its Done closes.
  */
  close: ReactNode;
}>): JSX.Element {
  return (
    <div
      data-part="sheet-header"
      className="sticky top-0 z-10 flex items-start gap-3 border-b border-transparent bg-ground px-6 pb-4 pt-6 group-data-[scrolled=true]:border-hairline"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">
        {kicker === undefined ? undefined : (
          <Mono step="xs" className="text-muted">
            {kicker}
          </Mono>
        )}
        <h2 tabIndex={-1} className={TITLE_CLASS[titleKind]}>
          {label}
        </h2>
      </div>
      {close}
    </div>
  );
}

/**
 * The ✕. While the sheet is locked it is quiet and does not point like a
 * control, because pressing it does nothing until the work ends (#2148).
 */
function CloseButton({
  isLocked,
  onClose,
}: Readonly<{ isLocked: boolean; onClose: () => void }>): JSX.Element {
  return (
    <button
      type="button"
      aria-label="Close"
      aria-disabled={isLocked || undefined}
      onClick={onClose}
      className="target -mr-3 inline-flex w-11 shrink-0 cursor-pointer items-center justify-center border-none bg-transparent p-0 text-ink aria-disabled:cursor-default aria-disabled:text-quiet"
    >
      <Icon name="close" size={20} />
    </button>
  );
}

/**
 * A ref callback for content swapped into a sheet that should be read out
 * from the top — a receipt, W3's photo check: it focuses the heading of
 * the sheet it has just been attached in. Outside a sheet it does nothing.
 */
export function focusSheetHeading(node: HTMLElement | null): void {
  node?.closest("dialog")?.querySelector<HTMLElement>("h2")?.focus();
}

/**
 * A sheet's pinned foot (R54·164.4), so the actions are always in view; in a
 * sheet that fits it sits under the body. Put it last, inside the form when
 * its actions submit one.
 */
export function SheetFooter({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <div
      data-part="sheet-footer"
      className="sticky bottom-0 z-10 -mx-6 mt-2 flex flex-col gap-3 border-t border-hairline bg-ground px-6 pb-6 pt-4"
    >
      {children}
    </div>
  );
}

/**
 * The sheet's surface. On a dark phone the ground, the scrim and the page are
 * one colour, so the sheet takes `--panel` with an edge and a grabber
 * (`ground-sheet`). At width it is `ground-drawer` over a transparent
 * backdrop. `shadow-lift` is `none` in dark, where the edge is `--hairline-2`
 * instead (R56·246). `z-40` matters only to a pane opened with `show()`, which
 * is not in the top layer.
 */
const SHEET_CLASS =
  "sheet-motion group fixed inset-x-0 bottom-0 top-auto z-40 m-0 max-h-[var(--sheet-cap)] w-full max-w-none overflow-y-auto rounded-t-sheet bg-ground p-0 text-ink backdrop:bg-scrim/60 max-wide:dark:ground-sheet max-wide:data-[stacked=under]:min-h-[calc(var(--over-height)+3rem)] wide:bottom-auto wide:left-auto wide:right-6 wide:top-[calc(var(--bar-height)+1.5rem)] wide:h-fit wide:max-h-[calc(100dvh-var(--bar-height)-3rem)] wide:max-w-panel wide:rounded-sheet wide:ground-drawer wide:dark:border-hairline-2 wide:backdrop:bg-transparent shadow-lift";

/**
 * The sheet already open beneath one about to open, if any. Design 165:
 * "never more than two", so one is all there can be. Asked before the new
 * one's `showModal()`, so the only open sheet is the other one.
 */
function openSheetBelow(): HTMLDialogElement | undefined {
  return (
    document.querySelector<HTMLDialogElement>(
      "dialog[data-slot='sheet'][open]",
    ) ?? undefined
  );
}

/**
 * Two sheets at once (Design 165): the lower one is held at least 48 taller
 * than the upper, so both top edges show. Measured once the upper is open,
 * since a closed `<dialog>` has no height.
 */
function stack(over: HTMLDialogElement, under: HTMLDialogElement): void {
  over.dataset.stacked = "over";
  under.dataset.stacked = "under";
  under.style.setProperty("--over-height", `${String(over.offsetHeight)}px`);
}

/**
 * Either sheet closing ends the stack: with "never more than two", one
 * sheet is left, and it is nobody's upper or lower. So every mark goes,
 * whichever sheet closed.
 */
function unstack(): void {
  for (const sheet of document.querySelectorAll<HTMLDialogElement>(
    "dialog[data-stacked]",
  )) {
    delete sheet.dataset.stacked;
    sheet.style.removeProperty("--over-height");
  }
}
