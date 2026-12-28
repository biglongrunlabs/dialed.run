import type { JSX } from "react";

import { Mono, Spoken } from "../../../../ui";

/**
 * Noted's sentence as drawn and as said: "… is now 1 of 1 in 38–46°" reads
 * "… in 38 to 46 degrees" (round 53 · 162.3). A sentence with no measure
 * in it is said as drawn.
 */
export interface NotedSentence {
  shown: string;
  said: string;
}

/**
 * A3's Noted block: the receipt for a logged verdict. It takes the submit's
 * place and the answer stays above it, read-only.
 *
 * Drawn only: the form's status region says `notedAnnouncement` when this
 * lands, so a second region or a read block would say it twice (#1639).
 *
 * With no sentence, when the verdict saved but the record's count failed to
 * come back, the receipt is "Noted" alone.
 */
export function NotedReceipt({
  sentence,
}: Readonly<{ sentence: NotedSentence | undefined }>): JSX.Element {
  return (
    <div
      data-slot="noted"
      aria-hidden="true"
      className="flex flex-col gap-2 rounded-card bg-teal p-4 text-accent-ink"
    >
      <Mono step="xs">Noted</Mono>
      {sentence === undefined ? undefined : (
        <p className="m-0 text-body font-semibold">
          {/* A sentence with no measure in it is one text, not two. */}
          {sentence.shown === sentence.said ? (
            sentence.shown
          ) : (
            <Spoken {...sentence} />
          )}
        </p>
      )}
    </div>
  );
}

/**
 * What the screen's status region says when Noted lands: the receipt's
 * own words, so a reader hears what the eye reads, once — in their said
 * form, since a status region is heard and never seen.
 */
export function notedAnnouncement(sentence: NotedSentence | undefined): string {
  return sentence === undefined ? "Noted." : `Noted. ${sentence.said}`;
}
