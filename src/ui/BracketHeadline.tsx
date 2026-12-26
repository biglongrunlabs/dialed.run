import type { ReactNode } from "react";

type HeadlineStep = "display" | "title";

const STEP_CLASS: Readonly<Record<HeadlineStep, string>> = {
  display: "m-0 font-display text-display uppercase",
  title: "m-0 font-display text-title uppercase",
};

/**
 * A display headline in pink brackets, for an empty or waiting state.
 *
 * `pending` makes the brackets breathe and nothing else move: the app's
 * waiting device, as `PendingLabel`'s. The brackets are hidden from a screen
 * reader, and the words are an `<h2>` because what is drawn as a headline is
 * announced as one.
 *
 * `step` is `display` for a screen's empty state, `title` inside a panel.
 */
export function BracketHeadline({
  children,
  pending = false,
  step = "display",
}: Readonly<{
  children: ReactNode;
  pending?: boolean;
  step?: HeadlineStep | undefined;
}>) {
  // Inline, not a flex row: a flex row gives wrapped words the whole width and
  // pushes the closing bracket to the far edge.
  const opening = pending ? "breathe mr-2 text-action" : "mr-2 text-action";
  const closing = pending ? "breathe ml-2 text-action" : "ml-2 text-action";
  return (
    <h2 className={STEP_CLASS[step]}>
      <span aria-hidden="true" className={opening}>
        [
      </span>
      {children}
      <span aria-hidden="true" className={closing}>
        ]
      </span>
    </h2>
  );
}
