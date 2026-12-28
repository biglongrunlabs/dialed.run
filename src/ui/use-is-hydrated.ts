import { useEffect, useState } from "react";

import { wasHydrated } from "./use-hydrated";

/**
 * Whether this render is the browser's, after hydration: `false` on the server
 * and in the hydration render, so the two agree, and `true` from the effect on.
 * For controls that need script.
 *
 * Seeded from `wasHydrated`, so a screen reached by a client navigation draws
 * them in its first render rather than swapping them in a frame later.
 *
 * No dependency array, for `useHydrated`'s reason.
 */
export function useIsHydrated(): boolean {
  const [isHydrated, setHydrated] = useState(wasHydrated);
  useEffect(() => {
    setHydrated(true);
  });
  return isHydrated;
}
