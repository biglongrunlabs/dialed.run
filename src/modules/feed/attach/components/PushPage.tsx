import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import { Icon, SECONDARY_PILL } from "../../../../ui";

/**
 * A picker at the desk is a push into the 620 column, not a sheet: a list that
 * can grow pushes, and the URL changes. A2b and A3b share this one frame, so
 * the two pushes of one flow cannot come apart.
 */

/**
 * The screen's column, or the page pushed into it. The screen is then
 * hidden rather than gone: it is still the same page, so what the runner
 * has done on it — A2's picks and held photo, A3's unsaved answer — is
 * there when they come back.
 */
export function PushFrame({
  pushed,
  children,
}: Readonly<{
  pushed: ReactNode;
  children: ReactNode;
}>): JSX.Element {
  return (
    <>
      {pushed}
      <div hidden={pushed !== undefined} className="flex flex-col gap-6">
        {children}
      </div>
    </>
  );
}

/**
 * The pushed page: its way back, then its body. `slot` names it for the
 * harness, as each screen's regions are named.
 */
export function PushPage({
  slot,
  back,
  children,
}: Readonly<{
  slot: string;
  back: ReactNode;
  children: ReactNode;
}>): JSX.Element {
  return (
    <div data-slot={slot} className="flex flex-col gap-6">
      {back}
      {children}
    </div>
  );
}

/**
 * The way back from a push: the board's back link, named for the screen
 * it returns to (Round 54 · 164b). That screen is this page with nothing
 * pushed, so it drops the search and keeps everything else.
 */
export function PushBack({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <Link
      to="."
      search={{}}
      className="target inline-flex items-center gap-2 self-start text-body text-ink no-underline"
    >
      <Icon name="back" size={20} />
      {children}
    </Link>
  );
}

const PUSH_TITLE_CLASS = "m-0 font-display text-title";

/**
 * The pushed page's heading, and the screen's one exposed h1 while it is up:
 * the screen under it is `hidden`, its own h1 with it (rule 04). The h1 scans
 * are told so in test/architecture/headings.ts.
 */
export function PushTitle({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  return <h1 className={PUSH_TITLE_CLASS}>{children}</h1>;
}

/**
 * Done on A2b's and A3b's pushed pages, and in A2b's sheet. A hairline pill: a
 * button that only closes is not a primary (D-186).
 */
export function PushDone({
  onDone,
}: Readonly<{ onDone: () => void }>): JSX.Element {
  return (
    <button
      type="button"
      onClick={onDone}
      className={`target ${SECONDARY_PILL}`}
    >
      Done
    </button>
  );
}
