import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import type { JSX, ReactNode } from "react";

import { viewerDayTimeLabel } from "../../../lib/dates";
import type { ViewerZone } from "../../../lib/dates";
import {
  BracketHeadline,
  ControlFailureBand,
  FormStatus,
  Icon,
  inFlight,
  Mono,
  MONO_CLASS,
  PendingLabel,
  PhoneBell,
  useControlAction,
} from "../../../ui";
import type { listNotifications } from "../service";
import { notificationTarget, type NotificationTarget } from "../target";

type NotificationRow = Awaited<ReturnType<typeof listNotifications>>[number];

/**
 * The server function is handed in by the route rather than imported:
 * `../functions` pulls TanStack Start's virtual server entry, and no test
 * can import a file that reaches it.
 */
export interface NotificationListProps {
  notifications: readonly NotificationRow[];
  /**
   * The press, held to the list it was made on (#1408): it marks the rows
   * at or below `through`, the newest it would clear, so a notice that
   * arrived or was raised again since stays unread.
   */
  markAllRead: (input: {
    data: { through: { createdAt: number; id: string } };
  }) => Promise<unknown>;
  /**
   * Whose clock the times read on: the home place's zone, else the
   * device's, else marked UTC (R-96).
   */
  viewer: ViewerZone;
}

/**
 * Screen M. Unread is the pink dot and ink, never a fill (184b). The row
 * above the list stays once nothing is unread and reads ALL READ, so the
 * list never jumps (184a).
 *
 * `data-part` names are what the conformance spec finds the regions by.
 */
export function NotificationList({
  notifications,
  markAllRead,
  viewer,
}: Readonly<NotificationListProps>) {
  return (
    <div className="flex flex-col gap-3">
      {/* `wrap-anywhere`: at 320 (reflow) the word may break rather than
          push the bell off the screen. */}
      <div className="flex items-start gap-3">
        <h1 className="m-0 min-w-0 flex-1 font-display text-title wrap-anywhere">
          Notifications
        </h1>
        <PhoneBell />
      </div>
      <div className="flex flex-col">
        <MarkAllRow notifications={notifications} markAllRead={markAllRead} />
        {notifications.length === 0 ? (
          <Quiet />
        ) : (
          <ul
            role="list"
            data-part="notification-list"
            className={`flex list-none flex-col divide-y divide-hairline p-0 ${PANEL_CLASS}`}
          >
            {notifications.map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                viewer={viewer}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * `-mx-5` cancels the phone's 20 gutter, so the panel runs edge to edge.
 */
const PANEL_CLASS =
  "m-0 -mx-5 border-y border-hairline bg-panel desk:mx-0 desk:overflow-hidden desk:rounded-card desk:border-x";

const COUNT_CLASS = `${MONO_CLASS.xs} text-muted`;

/**
 * 184a's row. An unread reminder for a verdict still owed counts but is not
 * markable, so it gets no button that could only do nothing.
 *
 * The button leaves once nothing is markable, which would drop focus to the
 * page in silence (#1120): so success is said, and focus goes to the count
 * line, which stays.
 */
function MarkAllRow({
  notifications,
  markAllRead,
}: Readonly<Omit<NotificationListProps, "viewer">>): JSX.Element {
  const navigate = useNavigate();
  const [marked, setMarked] = useState(0);
  // A new ref for each success, so React hands it the line again and it
  // takes focus once per success, never on the first draw. Null is the
  // line leaving (React calls the ref again then).
  const focusOnceMarked = useCallback(
    (line: HTMLSpanElement | null) => {
      if (line !== null && marked > 0) line.focus();
    },
    [marked],
  );
  const marking = useControlAction({
    action: (through: { createdAt: number; id: string }) =>
      markAllRead({ data: { through } }),
    kicker: "Nothing marked",
    succeeded: "All marked read.",
    // Back to the same screen, so the loader re-runs and the rows come
    // back as the server now has them rather than as this guesses.
    onSuccess: async () => {
      await navigate({ to: "/notifications" });
      setMarked((times) => times + 1);
    },
  });
  const unread = notifications.filter(
    (notification) => !notification.read,
  ).length;
  // Newest first, so the first markable row is the newest one it clears.
  const newestMarkable = notifications.find(
    (notification) => notification.markable,
  );
  return (
    <>
      <div
        data-part="mark-all-row"
        className="flex min-h-target items-center justify-between gap-4"
      >
        {/* MONO.xs as `Mono` draws it, on a span that can hold focus:
            `Mono` takes no ref. */}
        <span
          ref={focusOnceMarked}
          tabIndex={-1}
          data-part="unread-count"
          className={COUNT_CLASS}
        >
          {unread === 0 ? "All read" : `${String(unread)} unread`}
        </span>
        {newestMarkable === undefined ? undefined : (
          <button
            type="button"
            data-part="mark-all"
            data-state={marking.pending ? "pending" : "rest"}
            {...inFlight(marking.pending)}
            onClick={() => {
              void marking.run({
                createdAt: newestMarkable.createdAt,
                id: newestMarkable.id,
              });
            }}
            className="target cursor-pointer border-none bg-transparent p-0 text-body font-bold text-ink underline underline-offset-4"
          >
            <PendingLabel
              label="Mark all read"
              pendingLabel="Marking"
              pending={marking.pending}
            />
          </button>
        )}
      </div>
      <ControlFailureBand
        failure={marking.failure}
        onRetry={marking.retry}
        retryRef={marking.retryRef}
      />
      <FormStatus>{marking.status}</FormStatus>
    </>
  );
}

/**
S2b, confirmed verbatim, centred in the ruled panel (184c).
*/
function Quiet(): JSX.Element {
  return (
    <div
      data-part="notification-list"
      data-state="empty"
      className={`flex flex-col items-center gap-2 px-8 py-12 text-center ${PANEL_CLASS}`}
    >
      {/* A heading, as every other title-size line in the app is: a
          paragraph drawn as one is axe's `p-as-heading` (#566). */}
      {/* Drawn, not said (D-150): a reader hears "Quiet". */}
      <BracketHeadline step="title">Quiet</BracketHeadline>
      <p className="m-0 text-lead">
        Log a run and we&rsquo;ll ask you one question about it. That&rsquo;s
        most of what lands here.
      </p>
    </div>
  );
}

const ROW_CLASS = {
  unread: "flex items-start gap-3 px-6 py-3 text-ink no-underline",
  read: "flex items-start gap-3 px-6 py-3 text-quiet no-underline",
} as const;

function NotificationItem({
  notification,
  viewer,
}: Readonly<{
  notification: NotificationRow;
  viewer: ViewerZone;
}>): JSX.Element {
  const state = notification.read ? "read" : "unread";
  const target = notificationTarget(notification, viewer);
  const content = (
    <>
      {/* The dot's width is kept on a read row as indent, so the text
          column does not jump when a row is read. */}
      <span
        aria-hidden="true"
        className={`mt-2 block size-2 shrink-0 rounded-pill ${
          notification.read ? "" : "bg-action"
        }`}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {/* The dot is what the eye gets; a screen reader gets the word. */}
        {notification.read ? undefined : (
          <span className="sr-only">Unread</span>
        )}
        {/* A second line, which a Decline's reason is, keeps its break
            (R48·129f). */}
        <span
          data-part="notification-body"
          className="text-body font-normal whitespace-pre-line"
        >
          {notification.body}
        </span>
        <Mono step="xs" className="text-muted">
          {viewerDayTimeLabel(notification.createdAt, viewer)}
        </Mono>
      </span>
      {target === undefined ? undefined : (
        <Icon
          name="forward"
          size={16}
          className="shrink-0 self-center text-muted"
        />
      )}
    </>
  );
  return (
    <li data-part="notification-row" data-state={state}>
      {target === undefined ? (
        <div className={ROW_CLASS[state]}>{content}</div>
      ) : (
        <TargetLink target={target} className={ROW_CLASS[state]}>
          {content}
        </TargetLink>
      )}
    </li>
  );
}

/**
 * Where a row goes (`notificationTarget`): the row's whole width is the
 * link, so its hit area is the row.
 */
function TargetLink({
  target,
  className,
  children,
}: Readonly<{
  target: NotificationTarget;
  className: string;
  children: ReactNode;
}>): JSX.Element {
  switch (target.to) {
    case "garment": {
      return (
        <Link
          to="/closet/$itemId"
          params={{ itemId: target.itemId }}
          className={`target ${className}`}
        >
          {children}
        </Link>
      );
    }
    case "profile": {
      return (
        <Link
          to="/feed/u/$handle"
          params={{ handle: target.handle }}
          className={`target ${className}`}
        >
          {children}
        </Link>
      );
    }
    case "own-profile": {
      return (
        <Link to="/feed/me" className={`target ${className}`}>
          {children}
        </Link>
      );
    }
    case "upload": {
      return (
        <Link
          to="/runs/new"
          search={{ date: target.date }}
          className={`target ${className}`}
        >
          {children}
        </Link>
      );
    }
  }
}
