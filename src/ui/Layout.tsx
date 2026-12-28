import { useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { BellProvider } from "./PhoneBell";
import { TabBar } from "./TabBar";
import { TABS, bar, tabToLight, useSlowRoute } from "./tabs";
import { SignedOutFrame } from "./SignedOutFrame";
import { TopBar } from "./TopBar";
import { useHydrated } from "./use-hydrated";

/**
 * Page shell. Below `wide` the bar is the phone's tab bar, and each screen
 * seats the bell in its first row (`PhoneBell`); from `wide` one top bar holds
 * both.
 *
 * Both bars are in the DOM and CSS hides one: `data-ground="ink"` is an
 * attribute and cannot be set per breakpoint, so the inverted bar is its own
 * element. `./tabs` owns the destinations and their order for both.
 *
 * `bell` is passed in because `ui/` may not import `modules/`.
 */
export function Layout({
  children,
  bell,
  said,
  lightsNoTab,
}: Readonly<{
  children: ReactNode;
  bell?: ReactNode;
  /**
  For a not-found page: neither bar marks a tab, whatever the path (R62·361.3, "Never").
  */
  lightsNoTab?: boolean | undefined;
  /**
  One sentence for the status region once the screen has arrived: X2's "Closet didn't load." after a client navigation (#1121).
  */
  said?: string | undefined;
}>) {
  useHydrated();

  return (
    <div className="flex min-h-dvh flex-col bg-ground text-ink">
      <TopBar bell={bell} lightsNoTab={lightsNoTab} />
      {/* The page measure lives here rather than on each screen; the gutters
          are the screen's own padding. The tab bar is fixed to the bottom
          edge, so the content clears it below `wide`. This is the page's one
          `<main>`: a screen inside it brings none of its own. */}
      <main className="mx-auto w-full max-w-page flex-1 pb-24 wide:pb-0">
        <BellProvider value={bell}>{children}</BellProvider>
      </main>
      <TabBar lightsNoTab={lightsNoTab} />
      <SlowRouteStatus said={said} />
    </div>
  );
}

/**
 * The one announcement of a slow route, "Loading Closet." Here rather than in
 * the bars, since both are mounted and each would say it.
 *
 * The label is the destination's, since the router moves the location first; a
 * destination no tab owns says nothing. Once the screen has arrived the region
 * says `said`, so a load that failed is not followed by silence.
 */
function SlowRouteStatus({
  said = "",
}: Readonly<{ said: string | undefined }>) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const { isSlow } = useSlowRoute();
  const lit = tabToLight(pathname, bar.lastOnTab);
  const label = TABS.find((_tab, index) => index === lit)?.label;

  return (
    <span role="status" className="sr-only">
      {isSlow && label !== undefined ? `Loading ${label}.` : said}
    </span>
  );
}

/**
 * `SignedOutFrame` around a page in the page measure, for the signed-out
 * panels and the reading pages. Never the tab bar: every tab is a signed-in
 * place.
 */
export function SignedOutLayout({
  intoApp,
  children,
}: Readonly<{
  /**
  The bar's right side in place of Log in and Request access, as
  `SignedOutFrame` takes it (R58·267).
  */
  intoApp?: ReactNode;
  children: ReactNode;
}>) {
  return (
    <SignedOutFrame intoApp={intoApp}>
      <div className="mx-auto w-full max-w-page flex-1">{children}</div>
    </SignedOutFrame>
  );
}
