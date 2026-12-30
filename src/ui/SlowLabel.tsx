import type { JSX } from "react";

import { PendingWords } from "./form";
import { Spoken } from "./Spoken";

/**
 * A link's label as X3 draws it while its page is slow: in breathing
 * brackets once `useTappedSlow` says this was the link pressed, and
 * plain otherwise. On a whole-block link it is the date that breathes,
 * not the handle (round 47 #122). A bar's lit tab waits the same way.
 *
 * Nothing else moves, so the brackets hang either side of the words, which
 * stay in the line as they were. Not `PendingLabel`, which is for a
 * control: it keeps room for its brackets, and centres its words in a box
 * as wide as the column, so a row's label went to the middle (#2477).
 *
 * The label is text, or a pair drawn one way and said another (`Spoken`):
 * a card's "2h ago" is said "2 hours ago", waiting or not (#1633 A53).
 */
export function SlowLabel({
  label,
  isWaiting,
}: Readonly<{
  label: string | Readonly<{ shown: string; said: string }>;
  isWaiting: boolean;
}>): JSX.Element {
  const words = typeof label === "string" ? label : <Spoken {...label} />;
  if (!isWaiting) return <>{words}</>;
  // One inline run, whatever the link is: straight in a flex box (the wide
  // bar's tab), a hanging bracket goes to the box's start, over the word.
  return (
    <span>
      <PendingWords label={words} isHanging />
    </span>
  );
}
