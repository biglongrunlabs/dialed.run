import { useState, type DragEvent } from "react";

/**
 * Desktop Contract bend 1, as a hook: a file dropped on the well goes to the
 * same callback as a chosen one, so the size and type checks, W3's blur and
 * the upload are never forked.
 *
 * Not exported from `ui/index.ts`: `FileWell` and `PhotoRow` are the wells,
 * and a screen uses one of them rather than building its own.
 */
export interface FileDrop {
  isOver: boolean;
  /**
   * Spread onto the element that draws the well.
   *
   * `onDragOver` has to `preventDefault` or the drop never fires — the
   * browser's default for a dragged file is to open it, which in a flow
   * means leaving it.
   */
  handlers: {
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: () => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}

export function useFileDrop(onFiles: (files: FileList) => void): FileDrop {
  const [isOver, setIsOver] = useState(false);

  return {
    isOver,
    handlers: {
      onDragOver: (event) => {
        event.preventDefault();
        setIsOver(true);
      },
      onDragLeave: () => {
        setIsOver(false);
      },
      onDrop: (event) => {
        event.preventDefault();
        setIsOver(false);
        // Dragged text or a link has no files, and an empty list would take
        // the caller down its "you chose nothing" path.
        if (event.dataTransfer.files.length > 0) {
          onFiles(event.dataTransfer.files);
        }
      },
    },
  };
}
