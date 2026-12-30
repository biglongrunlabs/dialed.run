import type { JSX, ReactNode } from "react";

import { Bracketed } from "./Bracketed";
import { Mono } from "./Mono";
import { Spoken } from "./Spoken";

/**
 * A titled list that is absent rather than empty: in a `gap` column an empty
 * `<ul>` would leave a blank band, so with nothing to show it returns
 * `undefined`. Pass `whenEmpty` where the empty state is the point.
 *
 * The row is a render prop so each caller's `<li>` carries its own key.
 */
export function ListSection<TItem>({
  title,
  said,
  items,
  count,
  whenEmpty,
  hasCards = false,
  isRuled = false,
  children,
}: Readonly<{
  title: string;
  /**
   * The title as a screen reader should hear it, when the drawn one holds
   * a mark that is not a word (#1126: "Quarantine · 3", said "Quarantine,
   * 3"). Not with `count`, whose title is already one bracketed string.
   */
  said?: string | undefined;
  items: readonly TItem[];
  /**
   * Shows `[N title]` above the list in bracket notation, for a count that is
   * a measured value.
   */
  count?: boolean;
  /**
   * What to show instead of the list when there is nothing in it. Omitted,
   * the section renders nothing at all.
   */
  whenEmpty?: ReactNode;
  /**
   * The rows are cards that stand alone, 12 apart (SPACE[3]), as the
   * Desk's Review rows are (R55·197), rather than lines 4 apart.
   */
  hasCards?: boolean;
  /**
   * The rows are ruled, a hairline above the first and each row drawing
   * its own below, touching (R55·210's run rows), rather than 4 apart.
   */
  isRuled?: boolean;
  children: (item: TItem) => ReactNode;
}>): JSX.Element | undefined {
  const heading =
    count === true ? (
      <h2>
        {/* One string, not `{count} {title}`: React renders that as three
            text nodes, and Chromium drops the space between them from the
            heading's accessible name ("7waiting"), though it draws it. */}
        <Bracketed>{`${String(items.length)} ${title}`}</Bracketed>
      </h2>
    ) : (
      <Kicker title={title} said={said} />
    );

  if (items.length === 0) {
    if (whenEmpty === undefined) return undefined;
    return (
      <div className="flex flex-col gap-2">
        {heading}
        {whenEmpty}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {heading}
      <ul
        role="list"
        className={`m-0 flex list-none flex-col p-0 ${listGap(hasCards, isRuled)}`}
      >
        {items.map((item) => children(item))}
      </ul>
    </div>
  );
}

function listGap(hasCards: boolean, isRuled: boolean): string {
  if (hasCards) return "gap-3";
  if (isRuled) return "border-t border-hairline";
  return "gap-1";
}

/**
 * The plain heading, drawn one way and said another when `said` is given.
 */
function Kicker({
  title,
  said,
}: Readonly<{ title: string; said: string | undefined }>): JSX.Element {
  return (
    <h2>
      <Mono step="xs" className="text-muted">
        {said === undefined ? title : <Spoken shown={title} said={said} />}
      </Mono>
    </h2>
  );
}
