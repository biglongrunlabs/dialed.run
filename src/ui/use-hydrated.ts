import { useEffect } from "react";

/**
 * Stamps `html[data-hydrated="true"]` once React has attached. Hydration
 * resets controlled inputs, so a fill that lands before it is silently lost:
 * e2e specs wait on this attribute.
 *
 * Called by `Page` as well as `Layout`, because the onboarding flow's screens
 * have no `Layout`. No dependency array: writing the same string again is
 * free, and `[]` would leave a mutant no test can kill.
 */
export function useHydrated(): void {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true";
  });
}

/**
 * Whether the page had hydrated before this render: `true` in the first render
 * of a screen reached by a client navigation, `false` on the server and in the
 * hydration render, whose effects have not run yet. Read it once, at mount, to
 * draw what only a client navigation can know in the first render or never, so
 * nothing moves in after load.
 */
export function wasHydrated(): boolean {
  // No `document` on the server, where nothing has hydrated.
  return (
    typeof document !== "undefined" &&
    document.documentElement.dataset.hydrated === "true"
  );
}
