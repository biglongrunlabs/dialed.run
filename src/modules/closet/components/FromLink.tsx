import { useEffect } from "react";
import type { JSX, ReactNode } from "react";

import { HiVizChip, Mono, PendingLabel } from "../../../ui";

/**
 * A field the link filled: tagged FROM LINK, its box edged in teal, until
 * the runner changes it. A failing box keeps its ink edge, the error's mark.
 *
 * The wrapper is drawn whether the field is tagged or not, so a tag going
 * never remounts the control and focus stays put.
 */
export function FromLink({
  isActive,
  isTagged,
  children,
}: Readonly<{
  isActive: boolean;
  isTagged: boolean;
  children: ReactNode;
}>): JSX.Element {
  if (!isActive) return <>{children}</>;
  return (
    <div
      data-part="link-field"
      data-state={isTagged ? "from-link" : undefined}
      className={isTagged ? TAGGED_CLASS : UNTAGGED_CLASS}
    >
      {isTagged ? (
        <Mono step="xs" className="absolute top-0 right-0 text-dialed-text">
          From link
        </Mono>
      ) : undefined}
      {children}
    </div>
  );
}

const UNTAGGED_CLASS = "relative flex flex-col";
const TAGGED_CLASS =
  "relative flex flex-col [&_.field-box:not([data-invalid])]:border-dialed-text";

/**
The link row's [READING] while the page is read (390.2).
*/
export function ReadingMark(): JSX.Element {
  return (
    <span data-part="reading" className="flex items-center">
      <HiVizChip>
        <PendingLabel
          label=""
          pendingLabel="Reading"
          pending
          isReserved={false}
        />
      </HiVizChip>
    </span>
  );
}

/**
The miss band's words (Design 390.3, owner-approved).
*/
export const READ_MISSED = {
  kicker: "Couldn't read the page",
  sentence: "Fill in the rest yourself. The link stays on the piece.",
} as const;

/**
 * The band when the runner is out of reads: the page was never asked for,
 * so not "Couldn't read the page". `at` is when their reads come back
 * (`viewerClockDayLabel`).
 */
export function noReadsLeft(at: string): BandWords {
  return {
    kicker: "Link limit reached",
    sentence: `You can try this link at ${at}, or fill in the rest yourself.`,
  };
}

interface BandWords {
  kicker: string;
  sentence: string;
}

/**
 * One band above F's fields when the link filled nothing and will not. Not
 * the failure band, since the runner did nothing wrong: no role and no
 * retry. The form's status region says it, and focus stays where it is.
 */
export function ReadMissBand({
  words,
  announce,
}: Readonly<{
  words: BandWords;
  /**
  The form's one status region (`form.announce`).
  */
  announce: (sentence: string) => void;
}>): JSX.Element {
  const said = `${words.kicker}. ${words.sentence}`;
  useEffect(() => {
    announce(said);
  }, [announce, said]);
  return (
    <div
      data-part="read-missed"
      className="flex flex-col items-start gap-3 border border-ink p-4"
    >
      <HiVizChip>{words.kicker}</HiVizChip>
      <span className="text-body">{words.sentence}</span>
    </div>
  );
}
