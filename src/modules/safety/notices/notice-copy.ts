/**
 * The words of the notices `notices.ts` writes, apart from it because it
 * reaches D1 and a component test reads these too.
 */
import { APPEAL_ADDRESS } from "../../../lib/contracts/contact";

/**
The two subjects that have an author to tell.
*/
export type Authored = "entry" | "photo";

/**
 * What the author is told when a report hides their thing. One bell row,
 * so the heading ends with a full stop.
 */
export const HIDDEN_NOTICE: Readonly<Record<Authored, string>> = {
  photo:
    "Photo hidden while we review it. Someone reported a photo on your run, so other runners can't see it until a person reviews it, usually within a day. It was hidden automatically. We'll tell you what we decide.",
  entry:
    "Kit hidden while we review it. Someone reported a kit you shared, so other runners can't see it until a person reviews it, usually within a day. It was hidden automatically. We'll tell you what we decide.",
};

/**
 * What the author is told when a person leaves it up: the hide notice's
 * "We'll tell you what we decide", kept.
 */
export const KEPT_NOTICE: Readonly<Record<Authored, string>> = {
  photo: "We reviewed the reported photo on your run and left it up.",
  entry: "We reviewed your reported kit and left it up.",
};

/**
 * What the author is told when screening holds a kit photo (D-162): a
 * classifier flag, or a match to an image removed as intimate (D-147).
 */
export const SCREENING_HIDDEN_NOTICE =
  "Photo hidden while we review it. Our automatic screening flagged a photo on your run, so other runners can't see it until a person reviews it, usually within a day. We'll tell you what we decide.";

export const SCREENING_KEPT_NOTICE =
  "We reviewed the flagged photo on your run and left it up.";

export const REPORT_OUTCOME = {
  removed: "We removed what you reported.",
  kept: `We reviewed what you reported and left it up. We didn't find that it breaks our community rules. Disagree? Write to ${APPEAL_ADDRESS}.`,
} as const;

export type ReportOutcome = keyof typeof REPORT_OUTCOME;
