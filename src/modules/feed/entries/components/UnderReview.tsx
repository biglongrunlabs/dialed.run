import type { JSX } from "react";

import { Bracketed } from "../../../../ui";

/**
 * What a screen reader hears for the tag (round 29 #4): the board's own
 * sentence, since the brackets alone say nothing about who can see it.
 */
export const UNDER_REVIEW_NAME = "Under review, other runners can't see this";

/**
 * The author's own entry, hidden by reports pending review (R-62, D-67). Only
 * the author is ever shown it, because nobody else can reach the entry.
 *
 * The brackets do not breathe (D-90): only a pending press breathes. They are
 * hidden from assistive tech and the sentence is said instead. D carries the
 * band (`HIDDEN_WHILE_WE_CHECK`), never this tag.
 */
export function UnderReview(): JSX.Element {
  return (
    <span data-part="review-tag" className="whitespace-nowrap text-ink">
      <span aria-hidden="true">
        <Bracketed step="xs">Under review</Bracketed>
      </span>
      <span className="sr-only">{UNDER_REVIEW_NAME}</span>
    </span>
  );
}

/**
 * D's band for the same state, at the top of the author's own entry. It has no
 * retry, because there is nothing to retry, and never says who reported it,
 * why, or how long it takes.
 *
 * The detail names only Delete until a runner can edit a shared entry, which
 * puts "edit" back (D-224).
 */
export const HIDDEN_WHILE_WE_CHECK = {
  kicker: "Hidden while we check",
  message: "Other runners can't see this while we look at it.",
  detail: "You can still change its pieces or delete it.",
} as const;
