import { useCallback } from "react";

/**
 * A ref callback that focuses its element while `shouldFocus` is true. It
 * changes only with `shouldFocus`, so React does not call it on every render
 * and focus moves once.
 */
export function useFocusWhen(
  shouldFocus: boolean,
): (node: HTMLElement | null) => void {
  return useCallback(
    (node: HTMLElement | null) => {
      if (shouldFocus && node !== null) node.focus();
    },
    [shouldFocus],
  );
}
