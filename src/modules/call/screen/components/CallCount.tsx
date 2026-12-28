import type { JSX } from "react";

import { Mono } from "../../../../ui";
import type { B2Header } from "../../evidence";
import { countedLine, verdictsCounted } from "../facts";
import { SCREEN_WORDS } from "../words";
import { ScreenHeadline } from "./ScreenHeadline";

/**
 * C0b, below the verdict threshold: the count toward the first Call. No kit and
 * no why-nots are drawn here, whatever the view lists: below the threshold the
 * Call ranks and offers nothing.
 *
 * The count is the screen's one `h1` (`ScreenHeadline`). The space between the
 * number and its noun is typed, so the heading is said "7 more verdicts".
 *
 * `hasVerdicts` says whether the runner has given any verdict, counted or not.
 * No result carries it, so `CallTab` passes it; without it the line for
 * verdicts that do not count never shows.
 */
export function CallCount({
  header,
  hasVerdicts = false,
}: Readonly<{
  header: Extract<B2Header, { kind: "count" }>;
  hasVerdicts?: boolean | undefined;
}>): JSX.Element {
  const counted = verdictsCounted(header);
  return (
    <section
      data-part="count"
      className="flex flex-col gap-3 rounded-card bg-hi-viz p-5 text-accent-ink"
    >
      <Mono step="xs">{header.title}</Mono>
      <ScreenHeadline className="m-0 flex items-baseline gap-2">
        <span className="font-display text-display">
          {String(header.remaining)}
        </span>{" "}
        <span className="text-lead font-bold">{header.noun}</span>
      </ScreenHeadline>
      <Mono step="xs">{countedLine(counted)}</Mono>
      <NoneCounted isShown={counted === 0 && hasVerdicts} />
    </section>
  );
}

function NoneCounted({
  isShown,
}: Readonly<{ isShown: boolean }>): JSX.Element | undefined {
  return isShown ? (
    <p className="m-0 text-body">{SCREEN_WORDS.noneCounted}</p>
  ) : undefined;
}
