/**
 * The handle field's words, in one place so O0, Settings › Username and
 * their tests read the same strings.
 *
 * The shape refusals live in `usernameSchema`'s messages. The refusals here
 * are the ones only the server can make.
 */
import { RENAME_CAP, RENAME_WINDOW_DAYS } from "../../../lib/contracts";
import { HANDLE_CLAIMS_PER_HOUR } from "../../../lib/contracts/rate-limits";
import {
  proseDayLabel,
  viewerClockLabel,
  type ViewerZone,
} from "../../../lib/dates";
import type { HandleClaim } from "./username";

export const HANDLE_COPY = {
  label: "Username",
  /**
   * Drawn one way and said another (`Spoken` takes the pair): a screen reader
   * reads "3–20 … or _" as "3 dash 20 … or underscore".
   */
  rule: {
    shown: "3–20 letters, numbers or _.",
    said: "3 to 20 letters, numbers or underscores.",
  },
  /**
  What O0 and Settings add after the rule. A moderator's re-pick (round 27 #16) says the rule alone.
  */
  ruleReason: "It's on everything you share.",
  /**
   * O0's last sentence. Settings › Username is where it points, so that
   * page does not say it (B-16; owner, 2026-11-13).
   */
  changeLater: "You can change it in settings.",
  /**
  The band's kicker when the rename cap or the hour's claims refuse: the handle is what did not change.
  */
  notChanged: "Not changed",
} as const;

/**
 * Past the rename cap: the day the next change is allowed, on the runner's
 * clock. A day alone is not marked UTC.
 */
export function tooOftenMessage(until: number, viewer: ViewerZone): string {
  return `You've changed your username ${String(RENAME_CAP)} times in ${String(RENAME_WINDOW_DAYS)} days. You can change it again on ${proseDayLabel(until, viewer.homeZone)}.`;
}

/**
 * With one real, free suggestion when there is one. A reserved or flagged
 * handle never has one (D-57): a suggestion beside it would tell a prober
 * which names are on the list.
 */
export function takenMessage(
  handle: string,
  suggestion: string | undefined,
): string {
  return suggestion === undefined
    ? `@${handle} is taken. Try another.`
    : `@${handle} is taken. Try another, like @${suggestion}.`;
}

/**
 * Past the hour's handle claims (owner, 2026-11-24): how many, and the
 * time the hour ends, on the runner's clock.
 */
export function busyMessage(until: number, viewer: ViewerZone): string {
  return `You've tried ${String(HANDLE_CLAIMS_PER_HOUR)} usernames this hour. You can try again at ${viewerClockLabel(until, viewer)}.`;
}

/**
 * The band's sentence for a claim the rename cap or the hour's claims
 * refused, or nothing for any other answer: the band and the status
 * region both read it.
 */
export function capRefusal(claim: HandleClaim): string | undefined {
  if (claim.kind === "too_often") {
    return tooOftenMessage(claim.until, claim.viewer);
  }
  return claim.kind === "busy"
    ? busyMessage(claim.until, claim.viewer)
    : undefined;
}

/**
 * What the form's status region says when the rename cap or the hour's
 * claims refuse (rule 08), or nothing for any other answer.
 */
export function capSaid(claim: HandleClaim): string | undefined {
  const sentence = capRefusal(claim);
  return sentence === undefined
    ? undefined
    : `${HANDLE_COPY.notChanged}. ${sentence}`;
}
