import type { ComponentType, JSX, ReactNode } from "react";

import { counted } from "../../../../lib/counted";
import {
  Layout,
  Mono,
  PhoneBell,
  SignedOutLayout,
  Spoken,
} from "../../../../ui";
import type { BellState } from "../../../notifications";

/**
 * The reading page's frame, shared by the legal texts and `/open-source`.
 *
 * The measure (`max-w-column`) and the `lead` step are contract values, not
 * the board's. "Back to contents" is drawn only below the desk: from there up
 * the contents rail stays in view.
 */

/**
A count as it is heard: the bare number after a link reads "MIT, 57".
*/
export function packagesSaid(count: number): string {
  return counted(count, "package", "packages");
}

export interface ContentsEntry {
  readonly id: string;
  readonly title: string;
  readonly count?: number | undefined;
}

/**
 * The page's one `<main>` is `Layout`'s signed in. `SignedOutLayout` draws
 * none, so it is written here, and never in the frame.
 */
export function ReadingShell({
  bellState,
  bell,
  children,
}: Readonly<{
  /**
  The bell's counts for a signed-in reader; absent for a signed-out one.
  */
  bellState: BellState | undefined;
  bell: ComponentType<BellState>;
  children: ReactNode;
}>): JSX.Element {
  const Bell = bell;
  return bellState === undefined ? (
    <SignedOutLayout>
      <main>{children}</main>
    </SignedOutLayout>
  ) : (
    <Layout bell={<Bell {...bellState} />}>{children}</Layout>
  );
}

/**
 * The page's first row, ended by the phone bell: the kicker's row where there
 * is one, else the title's.
 */
function BellRow({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div
      data-part="reading-first-row"
      className="flex items-center justify-between gap-3"
    >
      {children}
      <PhoneBell />
    </div>
  );
}

function Title({ title }: Readonly<{ title: string }>) {
  return <h1 className="m-0 font-display text-display uppercase">{title}</h1>;
}

export function ReadingFrame({
  title,
  kicker,
  notice,
  contents,
  children,
}: Readonly<{
  title: string;
  kicker?: string | undefined;
  notice?: ReactNode;
  contents: readonly ContentsEntry[];
  children: ReactNode;
}>): JSX.Element {
  // Contents with counts (`/open-source`'s) are drawn as a tally of plain
  // rows; a legal text's are underlined links.
  const isTally = contents.some((entry) => entry.count !== undefined);
  return (
    // The rail is a fixed 240, so the text starts at one x on every page.
    <div className="px-5 pt-8 pb-16 desk:grid desk:max-w-page desk:grid-cols-[240px_minmax(0,1fr)] desk:gap-x-12">
      {/* The article's width, so the title and the notice sit over the text. */}
      <header className="flex max-w-column flex-col gap-2 desk:col-start-2 desk:row-start-1">
        {kicker === undefined ? undefined : (
          <BellRow>
            <Mono step="xs" className="text-muted">
              {kicker}
            </Mono>
          </BellRow>
        )}
        {kicker === undefined ? (
          <BellRow>
            <Title title={title} />
          </BellRow>
        ) : (
          <Title title={title} />
        )}
        {notice}
      </header>
      {/* None when a search leaves nothing: it would be an empty landmark. */}
      {contents.length === 0 ? undefined : (
        <nav
          id="contents"
          aria-label="Contents"
          // P4-03: at the desk the rail scrolls itself rather than running
          // below the fold: the window, less its top and bottom 32.
          className="mt-6 desk:sticky desk:top-8 desk:col-start-1 desk:row-span-2 desk:row-start-1 desk:mt-0 desk:max-h-[calc(100dvh-var(--spacing)*16)] desk:self-start desk:overflow-y-auto"
        >
          <h2 className="m-0 text-muted">
            <Mono step="xs">Contents</Mono>
          </h2>
          <ol
            role="list"
            className="m-0 mt-2 flex list-none flex-col gap-3 p-0 text-body"
          >
            {contents.map((entry) => (
              <li
                key={entry.id}
                className="flex items-baseline justify-between gap-2"
              >
                <a
                  href={`#${entry.id}`}
                  className={isTally ? TALLY_LINK_CLASS : LINK_CLASS}
                >
                  {entry.title}
                </a>
                {entry.count === undefined ? undefined : (
                  <Mono step="md" className="text-muted">
                    <Spoken
                      shown={String(entry.count)}
                      said={packagesSaid(entry.count)}
                    />
                  </Mono>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <article className="mt-8 flex max-w-column flex-col gap-4 text-lead desk:col-start-2">
        {children}
      </article>
    </div>
  );
}

/**
 * A line target (`a11y.css`), not a 44 box, so a short label keeps its count
 * close.
 */
const LINK_CLASS =
  "target-line inline-block text-ink underline underline-offset-4";
const TALLY_LINK_CLASS = "target-line inline-block text-ink no-underline";

/**
 * R55·222: a section of a long text opens on a hairline with 48 above it
 * (the article's 16 gap and this 32). `/open-source`'s groups are rows
 * that carry their own hairlines, so its sections are not ruled.
 */
const RULED_SECTION_CLASS =
  "mt-8 flex flex-col gap-4 border-t border-hairline pt-4";
const SECTION_CLASS = "flex flex-col gap-4 pt-4";

export function ReadingSection({
  id,
  heading,
  aside,
  ruled = false,
  children,
}: Readonly<{
  id: string;
  heading: ReactNode;
  aside?: ReactNode;
  ruled?: boolean;
  children: ReactNode;
}>) {
  return (
    <section
      aria-labelledby={id}
      className={ruled ? RULED_SECTION_CLASS : SECTION_CLASS}
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="m-0 font-display text-title">
          {heading}
        </h2>
        {aside}
      </div>
      {children}
      <a
        href="#contents"
        className="target self-start text-small text-ink underline underline-offset-4 desk:hidden"
      >
        Back to contents
      </a>
    </section>
  );
}
