import type { JSX, ReactNode } from "react";

/**
 * Screen B2's one `h1`, in every state. Written here and nowhere else in the
 * screen: `test/architecture/one-h1-per-route.test.ts` counts each `<h1>` in
 * the files a route renders, so two states each writing one would read as two
 * headings.
 */
export function ScreenHeadline({
  className,
  children,
}: Readonly<{ className: string; children: ReactNode }>): JSX.Element {
  return <h1 className={className}>{children}</h1>;
}
