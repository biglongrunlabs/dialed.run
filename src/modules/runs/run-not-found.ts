/**
 * What X1 (`NotFoundState`) says for a run that isn't there. Data only,
 * handed over by `src/named-not-found.tsx`: X1 is auth's, and a module
 * reaches auth only through its index, which reads the environment.
 */
export const RUN_NOT_FOUND = {
  sentence: "That run isn't in your runs. It may have been deleted.",
  to: "/runs",
  label: "Go to your runs",
  width: "column",
} as const;
