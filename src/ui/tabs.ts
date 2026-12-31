import { useRouterState, type LinkProps } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { isLogFlowPath, isRoutePath } from "../lib/nav-types";

/**
 * The bar's destinations, and which seat is lit. One table for both bars, the
 * phone's `TabBar` and the wide `TopBar`, because Desktop Contract DS1 needs
 * the same tabs in the same order. Its own file, so the wide bar does not
 * import the phone bar's markup.
 */

/**
 * The five bar entries, in order: the indicator's position is this array's
 * index.
 *
 * `+ Log` is a launcher, not a tab: logging a run is a task laid on top of
 * wherever you were, so the indicator never travels to it.
 */
export const TABS = [
  { to: "/feed", label: "Feed" },
  { to: "/closet", label: "Closet" },
  // One accessible name at every width; the phone's seat draws "+ Log" and
  // the top bar "+ Log a run".
  { to: "/runs/new", label: "+ Log", name: "Log a run", launcher: true },
  { to: "/call", label: "Call" },
  // `also`: screens under You whose routes live in other directories.
  // `/runs` owns `/runs/new` too, but the log flow lights the tab the runner
  // came from (`tabToLight`), never by path.
  {
    to: "/feed/me",
    label: "You",
    also: [
      "/onboarding/settings",
      "/safety/blocked",
      "/account/$section",
      "/account/username",
      "/runs",
    ],
  },
] as const satisfies readonly {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  /**
  The launcher's name, the same in both bars, where its label is not.
  */
  name?: string;
  launcher?: boolean;
  also?: readonly NonNullable<LinkProps["to"]>[];
}[];

/**
 * The launcher's seat, for the wide bar's pill. A tuple index rather than a
 * `.find()`, which would add an `undefined` arm no input can take;
 * `test/ui/tabs.test.ts` pins that this seat is the one with the flag.
 */
export const LAUNCHER = TABS[2];

/**
 * When the router may call a bar link the current *page*: on its own path,
 * whatever the query says. By default `Link` sets `aria-current="page"` on a
 * prefix match, so Feed would claim `/feed/entry/…`. A lit tab above the page
 * is `"true"`, which the bar says, not the router.
 */
export const PAGE_ONLY = { exact: true, includeSearch: false } as const;

/**
 * Whether `route` is `pathname` or an ancestor of it. Compared segment by
 * segment, so `/feed` does not claim `/feedback`, and `/account/$section`
 * owns `/account/email`.
 */
function isOwnerOf(route: string, pathname: string): boolean {
  const depth = route.split("/").length;
  return isRoutePath(route, pathname.split("/").slice(0, depth).join("/"));
}

/**
 * A tab's own path, then anything else it holds. A branch rather than
 * `?? []`, whose literal no test could tell from another.
 */
function ownedRoutes(tab: {
  to: string;
  also?: readonly string[];
}): readonly string[] {
  return tab.also === undefined ? [tab.to] : [tab.to, ...tab.also];
}

/**
 * Which tab owns a path, or `undefined` when none does (`/onboarding/name`),
 * and then no indicator is drawn.
 *
 * The deepest owner wins: `/feed/me` is beneath `/feed`, so first-match-wins
 * would light Feed on the runner's own profile.
 */
export function activeTabIndex(
  pathname: string,
  tabs: readonly {
    to: string;
    launcher?: boolean;
    also?: readonly string[];
  }[] = TABS,
): number | undefined {
  let found: number | undefined;
  // `""` owns every path, so the first tab that matches takes the seat; after
  // that a tab only takes it by being *inside* the incumbent. Asked with
  // `isOwnerOf` rather than by length, where `<` and `<=` could not be told
  // apart by any test.
  let deepest = "";
  for (const { index, route } of seatRoutes(tabs)) {
    if (!isOwnerOf(route, pathname) || !isOwnerOf(deepest, route)) continue;
    found = index;
    deepest = route;
  }
  return found;
}

/**
 * Every route a seat owns, tagged with the seat: a tab's own path and
 * whatever it names in `also`. A launcher owns none, since it opens a flow
 * and is never the lit tab.
 */
function seatRoutes(
  tabs: readonly { to: string; launcher?: boolean; also?: readonly string[] }[],
): { index: number; route: string }[] {
  return tabs
    .map((tab, index) => ({ tab, index }))
    .filter(({ tab }) => tab.launcher !== true)
    .flatMap(({ tab, index }) =>
      ownedRoutes(tab).map((route) => ({ index, route })),
    );
}

/**
 * Which seat is lit: the tab that owns this path or, inside the log flow, the
 * tab the runner was last on. Path is the wrong question there: two of the
 * flow's steps live under `/feed`, which would light Feed for a runner who
 * came from Closet.
 *
 * `lastOnTab` is `undefined` on a cold load into the flow, and none is lit.
 */
export function tabToLight(
  pathname: string,
  lastOnTab: number | undefined,
): number | undefined {
  return isLogFlowPath(pathname) ? lastOnTab : activeTabIndex(pathname);
}

/**
 * The last tab the runner was standing on (R-80). Module scope, because every
 * route remounts the bar; an object, because lint refuses assigning a module
 * variable inside a function.
 *
 * **Written only from an effect.** The server shares module scope between
 * requests and runs no effects, so one runner's bar can never be another's,
 * and the first client render agrees with the server's.
 *
 * One memory for both bars: both are mounted at once, and a memory each would
 * disagree when the window is resized.
 */
export const bar: { lastOnTab?: number | undefined } = {};

/**
 * How long a route change may take before the bar says it is waiting (X3).
 * A threshold, not a motion duration, so it is not in `DURATION`.
 */
export const SLOW_ROUTE_MS = 300;

/**
 * Whether the router has been loading the next screen for longer than
 * `SLOW_ROUTE_MS`. The old screen stays up meanwhile: X3 allows no skeleton,
 * so no route has a pending component.
 */
export function useSlowRoute(): { isSlow: boolean } {
  const isLoading = useRouterState({ select: (state) => state.isLoading });
  const [hasWaited, setHasWaited] = useState(false);

  useEffect(() => {
    if (!isLoading) return;
    const timer = globalThis.setTimeout(() => {
      setHasWaited(true);
    }, SLOW_ROUTE_MS);
    return () => {
      // Settled: forget the wait, and never let a timer from this load
      // fire into the next one.
      globalThis.clearTimeout(timer);
      setHasWaited(false);
    };
  }, [isLoading]);

  return { isSlow: hasWaited };
}
