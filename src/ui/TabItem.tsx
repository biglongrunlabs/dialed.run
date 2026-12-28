import { Link, type LinkProps } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import { PendingLabel } from "./form";
import { PAGE_ONLY } from "./tabs";

/**
 * A tab's label: the word, or — once its screen has taken over 300ms — the
 * word with breathing brackets.
 *
 * Only while waiting, so a resting tab's text is its label and nothing else.
 */
export function TabLabel({
  label,
  waiting,
}: Readonly<{ label: string; waiting: boolean }>): JSX.Element {
  return waiting ? (
    <PendingLabel label={label} pendingLabel={label} pending />
  ) : (
    <>{label}</>
  );
}

/**
 * One bar destination, shared by the phone bar and the wide one.
 *
 * `aria-current` is the router's `"page"` only on the tab's own path
 * (`PAGE_ONLY`; `Link` spreads it last). Anywhere else a lit tab says
 * `"true"`: it is the current item in the set, and the runner is not on its
 * page.
 *
 * Not while it waits: the old screen is still up and the router still marks
 * its tab the page, so a listener would hear two current tabs.
 */
export function TabItem({
  to,
  active,
  isSlow = false,
  itemClass,
  activeClass,
  restingClass,
  children,
}: Readonly<{
  to: NonNullable<LinkProps["to"]>;
  /**
  Lit: the runner is on this tab's page, beneath it, or in a flow over it.
  */
  active: boolean;
  /**
  The route under way has taken over 300ms (`useSlowRoute`): a lit tab is then waiting for its screen.
  */
  isSlow?: boolean | undefined;
  itemClass: string;
  activeClass: string;
  restingClass: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <li className={itemClass}>
      <Link
        to={to}
        activeOptions={PAGE_ONLY}
        aria-current={active && !isSlow ? "true" : undefined}
        className={`tab-label target ${active ? activeClass : restingClass}`}
      >
        {children}
      </Link>
    </li>
  );
}
