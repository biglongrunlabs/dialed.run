import type { JSX, ReactNode } from "react";

import { Mono } from "../../../../ui";
import {
  removalNotice,
  removalRuleLine,
  type RemovalReason,
} from "../../rules/contracts";

/**
 * A notice where the thing was. The §4a band's shape without hi-viz or a
 * retry, because nothing here is the runner's to fix.
 */
export function NoticeBand({
  kicker,
  message,
  detail,
  more,
  isKickerHeard = false,
}: Readonly<{
  kicker: string;
  message: string;
  detail?: string | undefined;
  more?: ReactNode;
  /**
   * Whether the screen's status region is saying the kicker now (#1123,
   * D-221): drawn, and hidden from a reader's way through the page, so it
   * is heard once.
   */
  isKickerHeard?: boolean | undefined;
}>): JSX.Element {
  return (
    <div
      data-part="notice-band"
      className="flex flex-col items-start gap-2 border border-ink p-4"
    >
      <Mono step="xs" isUnheard={isKickerHeard}>
        {kicker}
      </Mono>
      <span className="text-body">{message}</span>
      {detail === undefined ? undefined : (
        <span className="text-small text-quiet">{detail}</span>
      )}
      {more === undefined ? undefined : (
        <span className="text-small text-quiet">{more}</span>
      )}
    </div>
  );
}

/**
 * R-69 (round 27 #21): a garment photo the classifier has not cleared yet,
 * on its owner's garment detail. Only they can see it until then.
 */
export function PhotoBeingChecked(): JSX.Element {
  return (
    <NoticeBand
      kicker="Being checked"
      message="Other runners can't see this photo until it's checked, usually within a day."
    />
  );
}

const REMOVED_KICKER = {
  photo: "Photo removed",
  entry: "Removed from the feed",
} as const;

/**
 * Tells an author what came down and why, where it was: the statement of
 * reasons (SAF-8, D-145). `action` is the audit row's and is passed with
 * the reason, because neither implies the other: a Remove can carry the
 * copyright reason, and a removal request's takedown carries `intimate`
 * and answered no copyright notice.
 */
export function ContentRemoved({
  subjectType,
  action,
  reason,
}: Readonly<{
  subjectType: keyof typeof REMOVED_KICKER;
  action: "remove" | "takedown";
  reason: RemovalReason;
}>): JSX.Element {
  return (
    <NoticeBand
      kicker={REMOVED_KICKER[subjectType]}
      message={removalNotice(subjectType, action, reason)}
      detail={
        subjectType === "photo" ? "Your run and verdict stay." : undefined
      }
      more={removalRuleLine(action, reason)}
    />
  );
}
