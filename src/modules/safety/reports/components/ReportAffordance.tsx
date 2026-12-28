import type { JSX } from "react";
import { useCallback, useRef, useState } from "react";

import { ReportSheet, type ReportSubject } from "./ReportSheet";

/**
 * The foot link's words. A profile is the one subject W1 offers the block
 * on, so its link says so.
 */
function reportLabel(subject: ReportSubject): string {
  return subject.type === "profile"
    ? `Report or block ${subject.label}`
    : "Report this kit";
}

/**
 * The "Report" control and the sheet it opens, as a node a route hands to
 * a screen in `modules/feed`: one module's component may not deep-import
 * another's, and `modules/safety`'s barrel would drag drizzle into the
 * client bundle. The decisions live here because a route may not branch
 * (`server-functions-are-glue`).
 *
 * **Report waits for a confirmed address** (SAF-15, D-113), and the server
 * decides that: the link opens W1 for everyone, because the page's own
 * answer is only as fresh as its loader.
 *
 * **It can be open on arrival** (`isAsked`, #2164). Closing it unfiled
 * calls `onAnswered` once, so the page can take the ask off its address. A
 * filed report does not: a new address reloads the page, and the entry,
 * now hidden from its reporter, would turn them away.
 */
export function ReportAffordance({
  subject,
  viewerId,
  fileReport,
  blockRunner,
  isAsked = false,
  onAnswered,
}: Readonly<{
  subject: ReportSubject;
  /**
  Absent when signed out.
  */
  viewerId?: string | undefined;
  fileReport: Parameters<typeof ReportSheet>[0]["fileReport"];
  /**
   * A profile's "Block without reporting" (R55·214); absent on an entry.
   */
  blockRunner?: Parameters<typeof ReportSheet>[0]["blockRunner"];
  /**
  Whether the page's address asked for the sheet.
  */
  isAsked?: boolean | undefined;
  /**
  The asked-for sheet was closed with nothing filed.
  */
  onAnswered?: (() => void) | undefined;
}>): JSX.Element | undefined {
  const [isOpen, setIsOpen] = useState(isAsked);
  const owedRef = useRef(isAsked);
  // New on every close, so each one moves focus. A sent report closes
  // twice: once from the form, with the sheet still over the page and the
  // link unable to take focus, and once when the sheet has shut.
  const [lastClose, setLastClose] = useState<object>();
  const linkRef = useCallback(
    (node: HTMLButtonElement | null) => {
      // The page stays where it was, rather than scrolling to its foot.
      if (lastClose !== undefined) node?.focus({ preventScroll: true });
    },
    [lastClose],
  );
  // Flips on every opening and keys the sheet, so every report starts from
  // an empty one and ✕ really is "discard". It only has to differ from the
  // last opening's.
  const [generation, setGeneration] = useState<boolean>();

  // No report control when signed out, since the hide threshold counts
  // distinct accounts, or on your own thing. An absent author never equals
  // `viewerId`, which is defined by here.
  if (viewerId === undefined || subject.authorId === viewerId) return undefined;

  function close(): void {
    if (owedRef.current) {
      owedRef.current = false;
      onAnswered?.();
    }
    setIsOpen(false);
    // A sheet the link opened gives focus back to it. One open on arrival
    // has nowhere to give it back to, so the link gets it either way.
    setLastClose({});
  }

  return (
    <>
      {/* A text link, never a button shape a reader might take for part of
          the entry (round 22). */}
      <button
        ref={linkRef}
        type="button"
        className="target cursor-pointer self-start border-none bg-transparent p-0 py-3 text-small text-label underline underline-offset-4"
        onClick={() => {
          setGeneration((previous) => previous !== true);
          setIsOpen(true);
        }}
      >
        {reportLabel(subject)}
      </button>
      <ReportSheet
        key={String(generation)}
        open={isOpen}
        // On success `ReportSheet` calls `onFiled` and then `onClose`, so
        // `onFiled` only settles the ask and `close` does the closing.
        onClose={close}
        subject={subject}
        // A block needs somebody to block. An entry report names the
        // entry, not its author, so blocking is offered only where the
        // subject is a person; `blockWrites` holds the write side.
        canBlock={subject.type === "profile" && subject.authorId !== undefined}
        fileReport={fileReport}
        blockRunner={blockRunner}
        onFiled={() => {
          owedRef.current = false;
        }}
      />
    </>
  );
}
