import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import {
  ControlFailureBand,
  inFlight,
  INK_PILL_INLINE,
  LIST_PILL,
  PendingLabel,
  SECONDARY_PILL_INLINE,
  useControlAction,
} from "../../../../ui";
import type { ControlAction } from "../../../../ui";

/**
Follow, answered with when it was made.
*/
export type FollowAction = (input: {
  data: { userId: string };
}) => Promise<number>;

/**
Unfollow, held to the follow the pill showed (#1831).
*/
export type UnfollowAction = (input: {
  data: { userId: string; followedAt: number };
}) => Promise<unknown>;

export interface FollowToggle {
  isFollowing: boolean;
  control: ControlAction<[]>;
}

/**
 * Follow and Unfollow, as one control's state — H's header and each
 * runner-search row.
 *
 * **Round 23, item 9**: not optimistic. The label waits behind
 * `[ Following ]` or `[ Unfollowing ]` (the Accessibility Contract's
 * pair) and flips on success only; a failure names what is still true,
 * `Not following` / `Still following`. The sentence goes to the screen's
 * one status region through `onStatus`.
 *
 * **Follow waits for a confirmed address** (design 133, D-113: a
 * follower count is something other runners see); Unfollow does not. The
 * server's refusal of a Follow opens the root's "Confirm your email
 * first", and the pill stays as it was.
 *
 * A hook plus two pieces rather than one component, because the band sits
 * under the whole thing that failed: under H's pill, but under a search
 * row's full width — never squeezed beside a pill.
 */
export function useFollowToggle({
  runner,
  followedAt: initiallyFollowedAt,
  follow,
  unfollow,
  onStatus,
}: Readonly<{
  /**
   * Whom the pill follows, and the name the success sentence says: the
   * handle as `handleText` draws it, "@ravi_k".
   */
  runner: Readonly<{ userId: string; name: string }>;
  /**
  When the page showed them followed, or nothing while they are not.
  */
  followedAt: number | undefined;
  follow: FollowAction;
  unfollow: UnfollowAction;
  onStatus: (status: string) => void;
}>): FollowToggle {
  const [followedAt, setFollowedAt] = useState(initiallyFollowedAt);
  // A fresh read of the page is newer than what the pill held (#1831): a
  // follow made again in another tab has another time, and Unfollow names
  // it. Set during render, as React asks for state that follows a prop.
  const [shownAt, setShownAt] = useState(initiallyFollowedAt);
  if (shownAt !== initiallyFollowedAt) {
    setShownAt(initiallyFollowedAt);
    setFollowedAt(initiallyFollowedAt);
  }
  const isFollowing = followedAt !== undefined;
  const control = useControlAction<[]>({
    // The call and the flip are paired per direction: they are two
    // endpoints, and crossing them would leave the label saying the
    // opposite of the truth.
    action: async () => {
      const { userId } = runner;
      if (followedAt === undefined) {
        setFollowedAt(await follow({ data: { userId } }));
        return;
      }
      await unfollow({ data: { userId, followedAt } });
      setFollowedAt(undefined);
    },
    kicker: isFollowing ? "Still following" : "Not following",
    // "Following" is the in-flight word and also the result, so the pill
    // alone never says it worked (#1125, owner 2026-12-03).
    succeeded: `${isFollowing ? "Unfollowed" : "Following"} ${runner.name}.`,
    confirmTrigger: "follow",
  });
  const { status } = control;
  useEffect(() => {
    onStatus(status);
  }, [status, onStatus]);
  return { isFollowing, control };
}

/**
 * The pill. Its name is only the visible word; `describedBy` is the id of the
 * visible handle, so whose pill it is comes as its description (D-187).
 *
 * It is a toggle (`aria-pressed`): "Following" alone names a state, and does
 * not warn that pressing it unfollows. The state flips with the label, on the
 * server's answer.
 */
export function FollowPill({
  toggle,
  where,
  describedBy,
}: Readonly<{
  toggle: FollowToggle;
  where: "header" | "row";
  describedBy: string;
}>) {
  const { isFollowing, control } = toggle;
  const label = (
    <PendingLabel
      label={isFollowing ? "Following" : "Follow"}
      pendingLabel={isFollowing ? "Unfollowing" : "Following"}
      pending={control.pending}
    />
  );
  return (
    <button
      type="button"
      {...inFlight(control.pending)}
      aria-pressed={isFollowing}
      aria-describedby={describedBy}
      onClick={() => {
        void control.run();
      }}
      className={`target shrink-0 ${pillLook(where, isFollowing)}`}
    >
      {where === "header" ? (
        <HeldWidth isEdged={isFollowing}>{label}</HeldWidth>
      ) : (
        label
      )}
    </button>
  );
}

/**
 * One width in both states (R61·334.3: "so the row doesn't shift"). The
 * label shares a grid cell with an unseen copy of the widest words the
 * pill ever shows, in the heavier of its two weights, so Follow,
 * Following and each one's in-flight verb all sit in the same box.
 *
 * The hairline pill has a 1 edge and the ink pill has none, so the ink
 * pill pads that 1 a side: without it Follow was 2 narrower than
 * Following, which only a browser showed.
 */
function HeldWidth({
  isEdged,
  children,
}: Readonly<{ isEdged: boolean; children: ReactNode }>) {
  return (
    <span
      className={
        isEdged
          ? "grid justify-items-center"
          : "grid justify-items-center px-px"
      }
    >
      <span className="[grid-area:1/1]">{children}</span>
      <span
        aria-hidden="true"
        data-part="held-width"
        className="invisible font-bold [grid-area:1/1]"
      >
        <PendingLabel
          label="Following"
          pendingLabel="Unfollowing"
          pending={false}
        />
      </span>
    </span>
  );
}

/**
 * On H's header, ink Follow and hairline Following (R61·334.3), with no
 * width rule because the pill sits beside a name. Quieter on a list row
 * (R55·217), where a stack of filled pills outweighs the page.
 */
const PILL_LOOK = {
  header: {
    follow: INK_PILL_INLINE,
    following: SECONDARY_PILL_INLINE,
  },
  row: {
    follow: LIST_PILL,
    following:
      "cursor-pointer border-none bg-transparent px-2 py-2 text-body text-muted",
  },
} as const;

function pillLook(where: "header" | "row", isFollowing: boolean): string {
  return PILL_LOOK[where][isFollowing ? "following" : "follow"];
}

export function FollowBand({ toggle }: Readonly<{ toggle: FollowToggle }>) {
  return (
    <ControlFailureBand
      failure={toggle.control.failure}
      onRetry={toggle.control.retry}
      retryRef={toggle.control.retryRef}
    />
  );
}
