import { Link } from "@tanstack/react-router";

import { Icon, Mono } from "../../../ui";
import { BELL_NUMBER_CAP } from "../bell-cap";
import type { BellState } from "../bell-state";

function capped(count: number): string {
  return count > BELL_NUMBER_CAP
    ? `${String(BELL_NUMBER_CAP)}+`
    : String(count);
}

/**
 * A count as the bell's name says it: "more than 9" past the cap, since "9+"
 * read aloud is "nine plus".
 */
function spoken(count: number): string {
  return count > BELL_NUMBER_CAP
    ? `more than ${String(BELL_NUMBER_CAP)}`
    : String(count);
}

/**
 * The runs the bell's number counts, as its name says them (the owner,
 * 2026-12-24): each waits for a verdict, however old, so they are not
 * "new". One is "1 run needs a verdict".
 */
function waitingSaid(count: number): string {
  return count === 1
    ? "1 run needs a verdict"
    : `${spoken(count)} runs need a verdict`;
}

type BellMark = "number" | "dot" | "quiet";

/**
 * The number wins over the dot when both apply.
 */
function markOf(unreadCount: number, verdictsWaiting: number): BellMark {
  if (verdictsWaiting > 0) return "number";
  return unreadCount > 0 ? "dot" : "quiet";
}

/**
 * The bell's three states: a number when runs are waiting for a verdict,
 * because each one is a thing to do; a dot for anything else unread; nothing
 * otherwise, with the glyph in `--muted`.
 *
 * The count is as fresh as the page's own load. The bell never animates: it
 * changes state and stops.
 */
export function NotificationBell({
  unreadCount,
  verdictsWaiting,
}: Readonly<BellState>) {
  const mark = markOf(unreadCount, verdictsWaiting);
  const number = capped(verdictsWaiting);
  // The mark is drawn, so the name has to say it: a sighted runner reads
  // "3" or a dot, and a screen reader would otherwise hear "Notifications"
  // whatever the state. Round 26 #9 names two: "Notifications" and
  // "Notifications, 3 new". The number's name says what it counts (the
  // owner, 2026-12-24): "Notifications, 3 runs need a verdict". The dot
  // has no drawn name; it says how many unread rows it stands for, "N
  // new".
  const name: Readonly<Record<BellMark, string>> = {
    number: `Notifications, ${waitingSaid(verdictsWaiting)}`,
    dot: `Notifications, ${spoken(unreadCount)} new`,
    quiet: "Notifications",
  };

  return (
    <Link
      to="/notifications"
      data-state={mark}
      // Centred in its 44 target, so it lines up with the search glyph beside
      // it. The mark hangs from the glyph's own box: `items-start` lifted the
      // glyph 12px with it.
      className={`target flex items-center justify-center no-underline ${
        mark === "quiet" ? "text-muted" : "text-ink"
      }`}
    >
      {({ isActive }) => (
        <>
          <span data-slot="bell-glyph" className="relative flex">
            <Icon name="bell" size={20} />
            {/* The badge belongs to the 44 target, so on the phone it may
                cross the gutter. "9+" is the widest it gets. */}
            {mark === "number" ? (
              <Mono
                step="xs"
                isUnheard
                className="absolute top-0 left-3.5 rounded-pill bg-action px-1 font-semibold text-accent-ink ring-2 ring-ground"
              >
                {number}
              </Mono>
            ) : undefined}
            {mark === "dot" ? (
              <span className="absolute top-0 left-3.5 block size-2 rounded-pill bg-action" />
            ) : undefined}
          </span>
          {/* The name is said as `Spoken` says a measure: the mark is
              drawn for the eye, and the words below say it. Not a label
              laid over the link, which WCAG 2.5.3 reads against the drawn
              number. On Notifications itself the screen gives the count,
              and the bell's count is something else (verdicts
              waiting): there it is heard "Notifications, current page",
              drawn as ever (#1633 A55, owner 2026-12-08). */}
          <span className="sr-only">{isActive ? name.quiet : name[mark]}</span>
        </>
      )}
    </Link>
  );
}
