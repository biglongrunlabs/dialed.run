import {
  useNavigate,
  useRouterState,
  type LinkProps,
} from "@tanstack/react-router";
import { useEffect, type JSX } from "react";

import { Mono } from "./Mono";
import { SlowLabel } from "./SlowLabel";
import { TabItem } from "./TabItem";
import { TABS, bar, tabToLight, useSlowRoute } from "./tabs";

/**
 * The bar's one launcher (`Launcher`, below). A button, never a link: an
 * anchor announces a destination and can be marked current, and this opens the
 * log flow over wherever the runner is. No `aria-haspopup`: the flow is
 * routes, not a `<dialog>`, so it would promise a dialog that never opens.
 */
/**
 * The launcher's "+" is drawn and not said, as the top bar's is: a reader
 * that reads the button's content after its name heard "plus Log".
 */
function LauncherWords({ label }: Readonly<{ label: string }>): JSX.Element {
  // The launcher's label is its glyph, a space, then its word ("+ Log").
  const wordAt = label.indexOf(" ") + 1;
  return (
    <>
      <span aria-hidden="true">{label.slice(0, wordAt)}</span>
      {label.slice(wordAt)}
    </>
  );
}

function Launcher({
  to,
  label,
  name,
}: Readonly<{
  to: NonNullable<LinkProps["to"]>;
  label: string;
  name: string;
}>): JSX.Element {
  const navigate = useNavigate();

  return (
    <li className="text-center">
      <button
        type="button"
        // "Log a run" keeps the visible word first (WCAG 2.5.3) and is the top
        // bar's name too, so one control has one name at every width.
        aria-label={name}
        // `w-full`: a button shrinks to its text, where the links' anchors
        // fill their seat, so without it `+ Log` sits left of its column.
        className={`tab-label target ${RESTING_LABEL_CLASS} w-full bg-transparent p-0`}
        onClick={() => {
          void navigate({ to });
        }}
      >
        <Mono step="sm">
          <LauncherWords label={label} />
        </Mono>
      </button>
    </li>
  );
}

/**
 * Inactive labels are `--label`, the grey T1 gives a control's only label, not
 * `--muted`. The colour flips on the indicator's own 90ms.
 */
const ACTIVE_LABEL_CLASS =
  "flex items-center justify-center text-ink no-underline";
const RESTING_LABEL_CLASS =
  "flex items-center justify-center text-label no-underline";

/**
 * The five-tab shell footer, below 720 only; `TopBar` draws the same tabs from
 * there up.
 *
 * The active indicator slides and the content does not transition
 * (design/motion.js, "Tab switch"). The tabs are an equal-width grid so the
 * indicator can be a fifth of the track and move in whole multiples of itself,
 * with no label to measure.
 */
export function TabBar({
  lightsNoTab = false,
}: Readonly<{
  /**
  A not-found page marks no tab, whatever its path (R62·361.3).
  */
  lightsNoTab?: boolean | undefined;
}>) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const active = lightsNoTab ? undefined : tabToLight(pathname, bar.lastOnTab);
  const { isSlow } = useSlowRoute();

  useEffect(() => {
    // Only a real tab is worth recording. No check for the log flow: inside it
    // `active` is already the remembered value.
    if (active !== undefined) bar.lastOnTab = active;
  }, [active]);

  return (
    <nav
      // "Main", not "Primary": the Accessibility Contract's Tab bar row names
      // it.
      aria-label="Main"
      data-slot="tab-bar"
      data-part="tab-bar"
      className="fixed inset-x-0 bottom-0 border-t border-hairline bg-ground px-5 pb-[env(safe-area-inset-bottom)] wide:hidden"
    >
      {/* No vertical padding here: each seat is the 44 target itself, so
          all of the bar is tappable. */}
      <ul role="list" className="relative m-0 grid list-none grid-cols-5 p-0">
        {TABS.map((tab, index) =>
          // `in`, not `tab.launcher`: `as const satisfies` keeps each entry
          // at its literal type, and only one of them has the field at all.
          "launcher" in tab ? (
            <Launcher
              key={tab.to}
              to={tab.to}
              label={tab.label}
              name={tab.name}
            />
          ) : (
            <TabItem
              key={tab.to}
              to={tab.to}
              active={index === active}
              isSlow={isSlow}
              itemClass="text-center"
              activeClass={ACTIVE_LABEL_CLASS}
              restingClass={RESTING_LABEL_CLASS}
            >
              {/* The grid already holds each seat's width; the brackets
                  only say the tab is waiting (X3). */}
              <Mono step="sm">
                <SlowLabel
                  label={tab.label}
                  isWaiting={index === active && isSlow}
                />
              </Mono>
            </TabItem>
          ),
        )}
        {active === undefined ? undefined : (
          // A list item, because a `<ul>` may hold nothing else — and
          // absolutely positioned, so it is out of the grid's flow and
          // the five columns are still five columns. The track is the
          // `<ul>`'s own box, which is why `px-5` sits on the `<nav>`:
          // `inset-x-0` here has to mean "the width of the five tabs".
          <li
            aria-hidden="true"
            data-slot="tab-indicator"
            className="pointer-events-none absolute inset-x-0 bottom-0"
          >
            <span
              className="tab-indicator block w-1/5 border-b-2 border-action"
              style={{ translate: `${String(active * 100)}% 0` }}
            />
          </li>
        )}
      </ul>
    </nav>
  );
}
