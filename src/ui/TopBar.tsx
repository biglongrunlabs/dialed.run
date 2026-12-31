import {
  Link,
  useNavigate,
  useRouterState,
  type LinkProps,
} from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import { ACTION_PILL } from "./form";
import { Icon } from "./icons";
import { SlowLabel } from "./SlowLabel";
import { TabItem } from "./TabItem";
import {
  LAUNCHER,
  PAGE_ONLY,
  TABS,
  bar,
  tabToLight,
  useSlowRoute,
} from "./tabs";
import { Wordmark } from "./Wordmark";

/**
 * The one top bar, from `BREAKPOINT.wide` up. Not a sidebar: a left rail is
 * the Desk's chrome and marks a screen as operator-only.
 *
 * `data-ground="ink"` inverts the roles inside it, so the focus ring (`--ink`)
 * and the active underline (`--cold-text`) follow without being spelled. On a
 * dark page the block is `--panel` with a hairline (R50·143.1).
 *
 * The bell is `Layout`'s own node in a second seat, and it opens the
 * `/notifications` route, so no notification row is ever drawn inside this
 * inverted block.
 */

/**
 * Full bar height, so the active underline sits on the bar's own bottom edge
 * rather than under the word. The resting border is transparent rather than
 * absent, so a tab does not move 2px when it becomes the current one.
 */
const ACTIVE_LINK_CLASS =
  "flex h-full items-center border-b-2 border-cold-text px-3 text-body font-bold text-ink no-underline";
const RESTING_LINK_CLASS =
  "flex h-full items-center border-b-2 border-transparent px-3 text-body text-label no-underline";

/**
 * The launcher at width, as `TabBar`'s is on the phone: a `<button>`, never a
 * link, with no `aria-haspopup` because it navigates. No `aria-label`: its
 * visible words are its name, "Log a run", the same as the phone bar's.
 *
 * `ACTION_PILL`'s text is the fixed ink: inside this block `--ink` is chalk.
 */
function BarLauncher({
  to,
  name,
}: Readonly<{ to: NonNullable<LinkProps["to"]>; name: string }>): JSX.Element {
  const navigate = useNavigate();

  return (
    <button
      type="button"
      className={`target ${ACTION_PILL}`}
      onClick={() => {
        void navigate({ to });
      }}
    >
      {/* One inline run: as two flex items, the pill dropped the space
          after the "+" and drew "+Log a run". */}
      <span>
        <span aria-hidden="true">+ </span>
        {name}
      </span>
    </button>
  );
}

export function TopBar({
  bell,
  lightsNoTab = false,
}: Readonly<{
  bell?: ReactNode;
  /**
  A not-found page marks no tab, whatever its path (R62·361.3).
  */
  lightsNoTab?: boolean | undefined;
}>): JSX.Element {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  // Read, never written. `TabBar` is mounted at every width — `wide:hidden`
  // is CSS, not a mount — so its effect is the one writer, and two bars
  // reading one memory is what stops the hidden one remembering a
  // different tab than the visible one across a resize.
  const active = lightsNoTab ? undefined : tabToLight(pathname, bar.lastOnTab);
  const { isSlow } = useSlowRoute();

  return (
    <header
      data-ground="ink"
      // Full-bleed, so on a dark page only its bottom edge is ruled
      // (#632 R-01; `tokens.css`, `ground-panel-ruled`).
      data-edge="bottom"
      data-slot="top-bar"
      className="hidden bg-ground text-ink wide:block"
    >
      {/* The gutter is inside the page measure, as a page's is (R57·263):
          gutters belong to the page, so at desk the bar's content is the
          page's 1,132 and the wordmark starts on the page's edge. */}
      <div className="mx-auto flex h-[var(--bar-height)] w-full max-w-page items-stretch gap-5 px-6 desk:gap-8">
        {/* Links to Feed, the first tab: a shortcut, not another
            destination. */}
        {/* Named by the word it shows, "dialed.run", and nothing more
            (R57·255): the Wordmark says it once. */}
        <Link
          to="/feed"
          activeOptions={PAGE_ONLY}
          className="target flex items-center no-underline"
        >
          <Wordmark className="text-title" />
        </Link>

        <nav aria-label="Main" className="flex">
          <ul
            role="list"
            className="m-0 flex list-none items-stretch gap-1 p-0"
          >
            {TABS.map((tab, index) =>
              "launcher" in tab ? undefined : (
                <TabItem
                  key={tab.to}
                  to={tab.to}
                  // The index into `TABS`, not into the four that survive
                  // the filter: `tabToLight` answers in seats, and the
                  // launcher holds one.
                  active={index === active}
                  isSlow={isSlow}
                  itemClass="flex"
                  activeClass={ACTIVE_LINK_CLASS}
                  restingClass={RESTING_LINK_CLASS}
                >
                  {/* X3 at desk: the lit link's label breathes once its
                      screen is slow. */}
                  <SlowLabel
                    label={tab.label}
                    isWaiting={index === active && isSlow}
                  />
                </TabItem>
              ),
            )}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {/* A glyph that opens the search screen, not a field in the bar:
              a field has states nobody drew. */}
          <Link
            to="/feed/search"
            // The screen's own name, as Feed's link says it: one place,
            // one name (owner, 2026-12-03, #1128).
            aria-label="Find a runner"
            className="target inline-flex items-center justify-center no-underline"
          >
            <Icon name="search" size={20} />
          </Link>
          {bell}
          <BarLauncher to={LAUNCHER.to} name={LAUNCHER.name} />
        </div>
      </div>
    </header>
  );
}
