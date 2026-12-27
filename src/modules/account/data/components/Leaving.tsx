import { useState } from "react";
import type { JSX } from "react";

import { isAuthRequired } from "../../../../lib/auth-signal";
import { whileFresh } from "../../../../lib/seen-revision";
import { Mono, useControlAction } from "../../../../ui";
import { SignedOutPanel } from "../../../../ui/SignedOutPanel";
import type { KeepResult, LeavingView } from "../deletion";
import type { Refusal } from "../../components/ActionCard";
import {
  ActionCard,
  LogInAndReturn,
  LogInOrOpen,
  SignedInMark,
  useLogOutAction,
} from "../../components/ActionCard";

/**
 * Round 27 #14's two deletion pages, in the signed-out panel: "Delete
 * pending" — what a runner sees once they have asked, signed out on every
 * device — and "Delete pending sign in", what they see on logging in
 * inside the week. Logging in never cancels silently: Keep my account is
 * the only way back, and Log out leaves the date as it was.
 */
export function Leaving({
  view,
  keep,
  logOut,
  onKept,
  onStale,
}: Readonly<{
  view: LeavingView;
  /**
   * Keep, held to the request the page showed by the day it ends (#1408):
   * a runner who kept it and asked again has a new one, which a late Keep
   * leaves.
   */
  keep: (input: { data: { purgeAfter: number } }) => Promise<KeepResult>;
  logOut: () => Promise<unknown>;
  /**
  Where a kept account goes next (the route's to wire).
  */
  onKept: () => Promise<void>;
  /**
  Reads the page again when a Keep was refused for a request asked since.
  */
  onStale?: (() => void) | undefined;
}>): JSX.Element | undefined {
  // Nothing to say: the route has already sent this visitor home.
  if (view.state === "none") return undefined;
  const notice = (
    <Mono step="xs" className="text-cold-text">
      Deletion scheduled
    </Mono>
  );
  if (view.state === "scheduled") {
    return (
      <SignedOutPanel
        heading={`Your account will be deleted on ${view.day}`}
        notice={notice}
      >
        <div
          data-part="landing"
          data-state="scheduled"
          className="flex flex-col gap-6"
        >
          <p className="m-0 text-lead">
            You&apos;re logged out on every device. Changed your mind? Log in
            before then and choose to keep it.
          </p>
          <LogInOrOpen />
        </div>
      </SignedOutPanel>
    );
  }
  return (
    <SignedOutPanel
      heading="Keep your account?"
      notice={notice}
      intoApp={<SignedInMark />}
    >
      <KeepOrLeave
        day={view.day}
        keep={() =>
          whileFresh(
            () => keep({ data: { purgeAfter: view.purgeAfter } }),
            onStale,
          )
        }
        logOut={logOut}
        onKept={onKept}
      />
    </SignedOutPanel>
  );
}

function KeepOrLeave({
  day,
  keep,
  logOut,
  onKept,
}: Readonly<{
  day: string;
  keep: () => Promise<KeepResult>;
  logOut: () => Promise<unknown>;
  onKept: () => Promise<void>;
}>): JSX.Element {
  const [refusal, setRefusal] = useState<Refusal>();
  const keeping = useControlAction<[]>({
    action: async () => {
      const refused = await keepRefusal(keep);
      if (refused === undefined) await onKept();
      else setRefusal(refused);
    },
    kicker: "Still scheduled",
  });
  const leaving = useLogOutAction(logOut);
  return (
    <ActionCard
      primary={keeping}
      primaryLabel="Keep my account"
      primaryPendingLabel="Keeping"
      logOut={leaving}
      refusal={refusal}
    >
      <p className="m-0 text-lead">
        It&apos;s set to be deleted on {day}, with everything in it. Keep it and
        your runs, closet, kits and verdicts come back as they were.
      </p>
      {/* Round 28 #12: TYPE.small, muted, under a body that no longer
          promises Strava back. */}
      <p className="m-0 text-small text-muted">{STRAVA_STAYS_DISCONNECTED}</p>
    </ActionCard>
  );
}

/**
 * The refusal Keep's answer shows, or nothing when the account is kept,
 * with a signed-out refusal told apart from a failure: trying again
 * cannot work without a session. The server gives one answer to a visitor
 * whose session has ended and to a runner whose account the purge has
 * claimed (it deletes their sessions as it starts), so this page cannot
 * say which it was, and `SIGNED_OUT` is true of both. Any other failure is
 * still a failure to keep, with its band and retry.
 */
async function keepRefusal(
  keep: () => Promise<KeepResult>,
): Promise<Refusal | undefined> {
  try {
    const answer = await keep();
    return answer === "kept" ? undefined : TOO_LATE;
  } catch (error: unknown) {
    if (isAuthRequired(error)) return SIGNED_OUT;
    throw error;
  }
}

/**
 * Keep pressed after the purge has begun: nothing can stop it now, so
 * round 40 C1's band takes Keep's place — kicker NOT KEPT, as O0's.
 */
export const TOO_LATE: Refusal = {
  kicker: "Not kept",
  message: "Your account is already being deleted. It can't be kept now.",
};

/**
 * Keep pressed with nobody signed in (owner, 2026-12-24): the kicker is
 * Au7's, and Log in comes back here, where Keep is asked again.
 */
const SIGNED_OUT: Refusal = {
  kicker: "You were logged out",
  message:
    "Log in again to keep your account. If you can't log in, it's already being deleted.",
  wayOn: <LogInAndReturn />,
};

/**
 * What Keep does not bring back: the request revoked the Strava grant
 * (ACC-9, seam 5), and a kept account connects again itself. Built from
 * the Strava email's "Strava is disconnected"; round 28 #12 confirms it.
 */
const STRAVA_STAYS_DISCONNECTED =
  "Strava is disconnected, and stays that way until you connect it again.";
