import type { JSX, ReactNode } from "react";

/**
 * Screen B2's one `h1`, in every state. Written here and nowhere else in the
 * screen (`test/call/screen/one-h1.test.ts`), so no state can draw two.
 */
export function ScreenHeadline({
  className,
  children,
}: Readonly<{ className: string; children: ReactNode }>): JSX.Element {
  return <h1 className={className}>{children}</h1>;
}
