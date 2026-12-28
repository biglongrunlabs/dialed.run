import type { JSX } from "react";

import type { ClosetSearch } from "../inputs";

/**
 * The rest of the closet's search, as hidden fields, for a no-script GET form
 * that changes one part of it. Read off the search itself, not listed, so a
 * new filter rides along.
 */
export function HiddenSearch({
  search,
  omit,
}: Readonly<{
  search: ClosetSearch;
  /**
  What the form sets itself, in its own fields.
  */
  omit: readonly (keyof ClosetSearch)[];
}>): JSX.Element {
  const kept = Object.entries(search).filter(
    ([key, value]) =>
      value !== undefined && omit.every((omitted) => omitted !== key),
  );
  return (
    <>
      {kept.map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={String(value)} />
      ))}
    </>
  );
}
