/**
 * A piece that isn't there is named, in the column of the page it replaces,
 * and the way out is the closet rather than the feed.
 * `src/named-not-found.tsx` hands it to X1 (`NotFoundState`), since a module
 * reaches auth only through its index, which reads the environment.
 */
export const PIECE_NOT_FOUND = {
  sentence: "That piece isn't in your closet. It may have been deleted.",
  to: "/closet",
  label: "Go to your closet",
  width: "column",
} as const;
