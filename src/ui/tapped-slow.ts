import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useSlowRoute } from "./tabs";

/**
 * X3 for an in-screen link: the pressed link's own label breathes once its
 * navigation has run past `SLOW_ROUTE_MS`. A screen has many links, so this
 * one remembers it was pressed. It announces nothing: Layout's
 * `SlowRouteStatus` already does, and a reader must not hear it twice.
 */
export function useTappedSlow(): {
  isWaiting: boolean;
  onClick: () => void;
} {
  const isLoading = useRouterState({ select: (state) => state.isLoading });
  const { isSlow } = useSlowRoute();
  const [isTapped, setIsTapped] = useState(false);

  useEffect(() => {
    // Settled: whatever was pressed has arrived, or been left behind.
    if (!isLoading) setIsTapped(false);
  }, [isLoading]);

  return {
    isWaiting: isTapped && isSlow,
    onClick: () => {
      setIsTapped(true);
    },
  };
}
