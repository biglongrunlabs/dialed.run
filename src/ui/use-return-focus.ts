import { useRef } from "react";

/**
 * Focus that goes back to the control a step was opened from, once the step
 * closes (Accessibility Contract: never to `<body>`). `ref` goes on the
 * trigger; whatever closes the step calls `restore()`. A trigger that is not
 * on screen then takes focus when it mounts.
 *
 * **Focus follows the trigger across a remount.** A photo well's input is a
 * new element once it fills, and again while it uploads. If the old one held
 * focus as it left, its replacement takes it; if the runner had moved on,
 * nothing is stolen back.
 *
 * Deliberately not memoised: React then calls `ref` on every commit, detaching
 * first, while the old element is still in the page and can be asked.
 */
export function useReturnFocus(): {
  ref: (node: HTMLElement | null) => void;
  restore: () => void;
} {
  const current = useRef<HTMLElement | null>(null);
  const owesFocus = useRef(false);
  return {
    ref: (node) => {
      if (node === null) {
        // Detaching, with the element still in the page: whatever comes
        // next is owed focus exactly if this one held it.
        owesFocus.current =
          globalThis.document.activeElement === current.current;
      } else if (owesFocus.current) {
        node.focus();
      }
      current.current = node;
    },
    restore: () => {
      current.current?.focus();
      owesFocus.current = true;
    },
  };
}
