import { useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { wasHydrated } from "../../ui/use-hydrated";
import { savedPageSchema } from "./route-decisions";

/**
 * The page a refused save left, by name, for the terms prompt's D-102 line:
 * from history state (`ui/terms-refusal`), which a link cannot set.
 *
 * **In the first render or never**: the server has no history state and a
 * reload keeps it in the browser, so a server-rendered load leaves the line out
 * rather than move the page when it arrives late.
 */
export function useSavedPage(): string | undefined {
  const fromState = useLocation({
    select: (location) => location.state.savedPage,
  });
  const [isClientNavigation] = useState(wasHydrated);
  return isClientNavigation ? savedPageSchema.parse(fromState) : undefined;
}
