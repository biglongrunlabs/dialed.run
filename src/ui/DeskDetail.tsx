import { createContext, useContext, useSyncExternalStore } from "react";
import type { JSX, ReactNode } from "react";

import { Sheet } from "./Sheet";

/**
 * From `BREAKPOINT.desk` up: `--breakpoint-desk` in `src/styles.css`,
 * which a test pins this to.
 */
export const DESK_MEDIA_QUERY = "(min-width: 1040px)";

/**
 * `typeof`, not `?.`: the DOM types call `matchMedia` always present, but the
 * server has none.
 */
function deskQuery(): MediaQueryList | undefined {
  return typeof globalThis.matchMedia === "function"
    ? globalThis.matchMedia(DESK_MEDIA_QUERY)
    : undefined;
}

function onDeskChange(changed: () => void): () => void {
  const query = deskQuery();
  query?.addEventListener("change", changed);
  return () => {
    query?.removeEventListener("change", changed);
  };
}

/**
 * Whether the window is desk-wide now. With no query to ask, the server's
 * answer: desk, where the pane sits in the page.
 */
function isDeskNow(): boolean {
  return deskQuery()?.matches ?? true;
}

/**
 * The server renders the desk layout, and the first client render agrees
 * with it before the window's own answer takes over, so hydration never
 * meets a drawer the server did not send.
 */
function useIsDesk(): boolean {
  return useSyncExternalStore(onDeskChange, isDeskNow, () => true);
}

/**
 * What the operator picked. `name` is the pane's accessible name; `isCode`
 * draws it in mono as the drawer's title.
 */
type PickedThing = Readonly<{
  name: string;
  detail: ReactNode;
  isCode?: boolean;
}>;

/**
 * A Desk table and its detail. From `desk` a sticky pane sits beside the
 * table, holding what was picked or `idle`. Below it the picked thing opens in
 * a non-modal `Sheet`, so the table stays live; its ✕ and Escape unpick.
 *
 * In `ui/` because the tables are in two modules (safety's Runners, account's
 * Codes) and neither may import the other.
 */
export function DeskDetail({
  picked,
  idle,
  onUnpick,
  children,
}: Readonly<{
  picked: PickedThing | undefined;
  /**
  The pane's line while nothing is picked.
  */
  idle?: ReactNode;
  /**
  The drawer was closed: nothing is picked any more.
  */
  onUnpick: () => void;
  children: ReactNode;
}>): JSX.Element {
  const isDesk = useIsDesk();
  const hasPane = picked !== undefined || idle !== undefined;
  return (
    <div className={hasPane ? SPLIT_CLASS : WHOLE_CLASS}>
      {children}
      <Picked picked={picked} idle={idle} isDesk={isDesk} onUnpick={onUnpick} />
    </div>
  );
}

function Picked({
  picked,
  idle,
  isDesk,
  onUnpick,
}: Readonly<{
  picked: PickedThing | undefined;
  idle: ReactNode;
  isDesk: boolean;
  onUnpick: () => void;
}>): JSX.Element {
  // Only from `desk`: below it nothing stands beside the table, so the line
  // would sit at the foot of a long list.
  if (picked === undefined) {
    return idle === undefined ? (
      <></>
    ) : (
      <div data-part="desk-idle" className="hidden desk:block">
        {idle}
      </div>
    );
  }
  if (!isDesk) {
    return (
      <Sheet
        open
        isModal={false}
        label={picked.name}
        titleKind={picked.isCode === true ? "code" : "text"}
        onClose={onUnpick}
      >
        <InDrawer.Provider value>
          {/* The pane's own gap, so the drawer's blocks stand apart as
              they do at desk (R2-DESK-04): the Sheet's body sets none. */}
          <div data-part="desk-drawer-detail" className={DETAIL_GAP}>
            {picked.detail}
          </div>
        </InDrawer.Provider>
      </Sheet>
    );
  }
  return (
    <aside
      aria-label={picked.name}
      data-part="desk-pane"
      className={PANE_CLASS}
    >
      {picked.detail}
    </aside>
  );
}

/**
Whether the detail is in the drawer, whose title already names it.
*/
const InDrawer = createContext(false);

/**
 * The detail's own name line. Drawn in the desk pane, which is named only by
 * `aria-label`; not in the drawer, whose title already says it.
 */
export function DeskPaneName({
  children,
}: Readonly<{ children: ReactNode }>): ReactNode {
  return useContext(InDrawer) ? undefined : children;
}

/**
 * `minmax(0,1fr)`, not an implicit `auto` track, which would grow to the
 * longest line's min-content and overflow the screen. The second track only
 * when there is a pane to hold.
 */
const WHOLE_CLASS = "grid grid-cols-[minmax(0,1fr)] items-start gap-6";
const SPLIT_CLASS = `${WHOLE_CLASS} desk:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]`;

const DETAIL_GAP = "flex flex-col gap-4";

const PANE_CLASS = `${DETAIL_GAP} rounded-card border border-hairline bg-panel p-5 desk:sticky desk:top-6`;
