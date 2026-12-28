/**
 * Visual Crossing's licence requires this credit, legible, near the data and
 * linked, wherever its data or anything derived from it is shown; a separate
 * credits page does not do. The wording is D-144's.
 *
 * In the same tab: nothing marks a new tab, so none opens.
 *
 * In `ui/` rather than `modules/weather/` because that module's barrel exports
 * `attachObservation`, which reaches `src/env`: a component importing it breaks
 * `npm run build`, and dependency-cruiser forbids going past the barrel.
 */
/**
The licence's sentence (D-144): the words, or the name a shorter form is heard by.
*/
const CREDIT = "Weather data provided by Visual Crossing";

/**
 * The card's label (Round 54 · 170): the provider's name, the end of the
 * sentence it is heard by. Exported so a card can keep room for it.
 */
export const CREDIT_LABEL = "Visual Crossing";

export function WeatherAttribution({
  isRepeat = false,
  isCompact = false,
  isSmall = false,
}: Readonly<{
  /**
   * The same credit again, on a list where an earlier item already says
   * it: still drawn, and kept out of the accessibility tree and the Tab
   * order, so a screen reader hears it once rather than once a card
   * (R-179). The licence asks for the credit to be *displayed* near the
   * data, and it is; nothing visible changes.
   */
  isRepeat?: boolean;
  /**
   * The card's form (Round 54 · 170): "VISUAL CROSSING", MONO.xs, muted
   * and underlined, the last item on a card's conditions strip, in a 44
   * target. It is heard by the sentence, so D-144's words are kept for
   * anyone who hears it; the drawn words are the end of that name.
   */
  isCompact?: boolean;
  /**
   * The sentence at TYPE.small rather than TYPE.micro, still muted and
   * not mono: under YOUR COVERAGE's last rung (Design 429).
   */
  isSmall?: boolean;
}>) {
  const link = {
    href: "https://www.visualcrossing.com/",
    rel: "noreferrer",
    "aria-hidden": isRepeat ? true : undefined,
    tabIndex: isRepeat ? -1 : undefined,
  } as const;
  // Two anchors, not one with a switched attribute: the sentence takes
  // WCAG 2.5.8's inline exception, written out so the target audit reads
  // it; the label is a standalone 44 target.
  return isCompact ? (
    <a
      {...link}
      aria-label={isRepeat ? undefined : CREDIT}
      className={COMPACT_CLASS}
    >
      {CREDIT_LABEL}
    </a>
  ) : (
    <a
      data-target="inline"
      {...link}
      className={isSmall ? SMALL_CLASS : SENTENCE_CLASS}
    >
      {CREDIT}
    </a>
  );
}

const COMPACT_CLASS =
  "target -my-3 inline-flex items-center py-3 font-mono text-mono-xs whitespace-nowrap text-muted uppercase underline underline-offset-4";

const SENTENCE_CLASS = "text-micro text-muted no-underline";
const SMALL_CLASS = "text-small text-muted no-underline";
