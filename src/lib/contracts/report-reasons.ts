/**
 * What a runner says is wrong: one table per kind of report sheet, and the
 * values `reports.reason` may hold, derived from both.
 *
 * In `lib/` because the schema reads it, and `src/db/` may import only
 * `src/lib/`. The labels are the design's sentences, "a runner would say, not
 * policy categories"; the values are what is stored.
 */

import { nonEmpty } from "../narrow";

/**
 * W1: what an entry, a photo or a product name can be reported for. These
 * are the reasons that can hide a subject, so the moderation thresholds'
 * config is keyed by exactly these (`modules/safety/screening/thresholds`).
 */
export const reportReasons = [
  { value: "explicit", label: "The photo shows someone inappropriately" },
  // The one reason on the TAKE IT DOWN Act's clock (`reasonsOnTheClock`).
  {
    value: "intimate",
    label: "It's an intimate image of someone, shared without their consent",
  },
  { value: "harassment", label: "Harassment aimed at someone" },
  { value: "spam", label: "It's an ad, or it's spam" },
  { value: "not_theirs", label: "This isn't their run or their gear" },
  { value: "other", label: "Something else" },
] as const;

/**
 * R55·214: what a profile can be reported for, "profile reasons only".
 * Three share a stored value with W1's (harassment, spam, other), and two
 * are a profile's own (owner, 2026-11-13). A profile report never hides
 * anything (`hiddenByReport`), so none of these needs a threshold.
 */
export const profileReportReasons = [
  { value: "offensive", label: "Their name or photo is offensive" },
  { value: "harassment", label: "They're harassing someone" },
  {
    value: "impersonation",
    label: "They're pretending to be someone else",
  },
  { value: "spam", label: "It's an ad, or it's spam" },
  { value: "other", label: "Something else" },
] as const;

export type EntryReportReason = (typeof reportReasons)[number]["value"];
export type ProfileReportReason =
  (typeof profileReportReasons)[number]["value"];

export type ReportReason = EntryReportReason | ProfileReportReason;

/**
 * The stored values, once each, in W1's order and then a profile's own:
 * the column's enum and the parser's.
 */
export function storedReportReasons() {
  return nonEmpty([
    ...new Set<ReportReason>(
      [...reportReasons, ...profileReportReasons].map((reason) => reason.value),
    ),
  ]);
}
