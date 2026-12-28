import { viewTransitionTypesFor } from "../nav-types";
import type { NavChange } from "../nav-types";
import { WIDE_MEDIA_QUERY } from "./vitals";

/**
 * Whether the window is in the wide columns (`BREAKPOINT.wide`). Asked at
 * each navigation, because the window may have been resized since.
 */
function isWideNow(): boolean {
  return matchMedia(WIDE_MEDIA_QUERY).matches;
}

/**
 * The router's `types`. Client-only: TanStack resolves `types` inside
 * `startViewTransition`, which never runs on the server. The decision is
 * `lib/nav-types`; this adds only the window.
 */
export function navTransitionTypes(change: NavChange): string[] | false {
  return viewTransitionTypesFor(change, isWideNow());
}
