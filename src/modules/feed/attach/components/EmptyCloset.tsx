import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { JSX, ReactNode } from "react";

import { Mono } from "../../../../ui";
import { CATEGORY_CHIP_CLASS } from "./KitPicker";

/**
 * F in its sheet: open or not, and the two ways it closes, the second with the
 * saved piece's id. A render slot, because only a route may import another
 * module's component file.
 */
export type RenderAddPiece = (
  sheet: Readonly<{
    open: boolean;
    onClose: () => void;
    onAdded: (itemId: string) => void;
  }>,
) => ReactNode;

/**
 * The chip's words. The "+" before them is drawn only, so it is heard "Add a
 * piece".
 */
const ADD_A_PIECE = "Add a piece";

/**
 * A2 with an empty closet: one chip, which opens F in the route's sheet. A
 * save closes it, picks the piece and reads the closet again.
 */
export function EmptyCloset({
  renderAddPiece,
  onAdded,
}: Readonly<{
  renderAddPiece: RenderAddPiece;
  /**
  Pick the saved piece, as a tap on its tile would.
  */
  onAdded: (itemId: string) => void;
}>): JSX.Element {
  const router = useRouter();
  const [isAdding, setIsAdding] = useState(false);

  async function added(itemId: string): Promise<void> {
    setIsAdding(false);
    onAdded(itemId);
    // The context, with the new piece in its group.
    await router.invalidate();
  }

  return (
    <section
      data-slot="closet-picker"
      data-state="empty"
      aria-labelledby="closet-picker-heading"
      className="flex flex-col gap-3"
    >
      {/* No suggestion can come from an empty closet, so no "Or". */}
      <h2 id="closet-picker-heading" className="m-0 text-muted">
        <Mono step="xs">From the closet</Mono>
      </h2>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            setIsAdding(true);
          }}
          className={`target ${CATEGORY_CHIP_CLASS.resting}`}
        >
          <Mono step="xs">
            <span aria-hidden="true">+ </span>
            {ADD_A_PIECE}
          </Mono>
        </button>
      </div>
      {renderAddPiece({
        open: isAdding,
        onClose: () => {
          setIsAdding(false);
        },
        onAdded: (itemId) => {
          void added(itemId);
        },
      })}
    </section>
  );
}
