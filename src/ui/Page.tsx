import type { JSX, ReactNode } from "react";

import { focusOnMount } from "./focus-on-mount";
import { PhoneBell } from "./PhoneBell";
import { useHydrated } from "./use-hydrated";

/**
 * The column a page's content sits in, and its heading. The caller supplies
 * the shell around it (`Layout`, `OnboardingShell` or the Desk's): `Layout`'s
 * bell comes from `modules/`, which `ui/` may not import.
 */
/**
 * The app's one column: MEASURE.column, centred, from 720 up, and full width
 * below. The cap starts at 720, not at 620, so a 620–719 window fills and a
 * full-bleed header reaches both edges.
 *
 * Exported so a screen that draws its own column uses this one.
 */
export const COLUMN = "mx-auto w-full wide:max-w-column";

/**
 * **`column`** is every signed-in screen. **`page`** is the closet list's
 * MEASURE.page, for a system state that replaces it (R55·185). **`panel`**
 * is the root crash alone (R62·342): 168.1 withdrew it at width from every
 * other `Page`, and the signed-out screens draw their own
 * (`SignedOutPanel`).
 */
type PageWidth = "column" | "page" | "panel" | "step" | "close" | "table";

/**
 * An onboarding step, and P3's close, take the same column as every other
 * screen. The two names stay apart so their widths can part.
 */
const STEP = COLUMN;

/**
 * Gutters belong to the page, never to a column, so from 720 a column has none
 * and the measure sets its edge. The page measure holds its gutters inside.
 * The phone's is 20 on every width but `page`, which keeps the closet's 16.
 */
const COLUMN_GUTTER_CLASS = "px-5 wide:px-0";

const WIDTH_CLASS: Readonly<Record<PageWidth, string>> = {
  column: `${COLUMN} ${COLUMN_GUTTER_CLASS}`,
  page: "mx-auto w-full max-w-page px-4 wide:px-6",
  // `SignedOutPanel`'s measure and gutter.
  panel: "mx-auto w-full max-w-panel px-5 wide:px-6",
  step: `${STEP} ${COLUMN_GUTTER_CLASS}`,
  close: `${STEP} ${COLUMN_GUTTER_CLASS}`,
  // Every Desk page: the whole width beside the rail, up to MEASURE.page,
  // left-aligned. `DeskShell` holds the column pages to 620 inside it.
  table: "max-w-page px-5 wide:px-6",
};

export function Page({
  title,
  kicker,
  width = "column",
  headingAction,
  back,
  focusTitle = false,
  children,
}: Readonly<{
  /**
   * Omitted by a page whose own content owns the heading. Words, or a
   * drawn word with more said behind it: run detail's "Run" is heard
   * with its day (`RunTitle`, #1634 A21).
   */
  title?: ReactNode;
  /**
   * Sits above the heading in one group with it, as an onboarding step's
   * progress does (`OnboardingProgress`, round 47 #120).
   */
  kicker?: ReactNode;
  width?: PageWidth | undefined;
  /**
   * Sits opposite the heading. Not named `action`: the typed-routing lint rule
   * reads any `/…` literal under an `action` attribute as a form's URL.
   */
  headingAction?: ReactNode;
  /**
   * A sub-page's way back. It sits above the heading, where a back link
   * belongs, and the phone's bell shares its row (Design 169.1), so the
   * heading row then holds no bell.
   */
  back?: ReactNode;
  /**
   * Lands focus on the heading at mount, for a screen the runner was sent back
   * to read again.
   */
  focusTitle?: boolean | undefined;
  children: ReactNode;
}>): JSX.Element {
  // Onboarding renders `Page` with no `Layout`, so this is where those
  // screens get their hydration signal. Harmless when both are present —
  // the attribute is set to the same value twice.
  useHydrated();

  return (
    <div
      // Each width says its own gutter, since a column has none from 720.
      className={`flex w-full ${WIDTH_CLASS[width]} flex-col gap-6 py-8`}
    >
      {back === undefined ? undefined : (
        <div
          data-part="page-back"
          className="flex items-center justify-between"
        >
          {back}
          <PhoneBell />
        </div>
      )}
      {title === undefined ? undefined : (
        // The row is unconditional rather than appearing with `headingAction`,
        // so a heading does not shift when one is added: `justify-between`
        // with a single child puts it exactly where a block-level `h1`
        // sits. `m-0` because the column's `gap-6` owns the spacing.
        <PageHeading kicker={kicker}>
          <div className="flex items-center justify-between gap-3">
            <h1
              ref={focusTitle ? focusOnMount : undefined}
              tabIndex={focusTitle ? -1 : undefined}
              className="m-0 font-display text-display uppercase"
            >
              {title}
            </h1>
            {/* The title's action, then the phone's bell: the bell is the
                row's last thing (Design 169.1), unless a back row above
                already holds it. */}
            <div className="flex items-center gap-3">
              {headingAction}
              {back === undefined ? <PhoneBell /> : undefined}
            </div>
          </div>
        </PageHeading>
      )}
      {children}
    </div>
  );
}

/**
 * The heading row, and the kicker over it when there is one: one group,
 * so the two sit SPACE[2] apart (tokens.js: "Inside a row or chip:
 * SPACE[2]–SPACE[3]") rather than at the column's gap between groups.
 */
function PageHeading({
  kicker,
  children,
}: Readonly<{ kicker: ReactNode; children: ReactNode }>): JSX.Element {
  return kicker === undefined ? (
    <>{children}</>
  ) : (
    <div className="flex flex-col gap-2">
      {kicker}
      {children}
    </div>
  );
}
