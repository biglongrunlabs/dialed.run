import type { JSX, ReactNode } from "react";

import { Wordmark } from "./Wordmark";

/**
 * The shell an onboarding step wears: a bar with only the wordmark at every
 * width, and that not a link, since there is nowhere to go yet. It owns the
 * page's one `<main>`.
 */
export function OnboardingShell({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col bg-ground text-ink">
      <header data-part="top-bar" className="border-b border-hairline py-4">
        {/* The gutter is inside the page measure (R57·263). */}
        <div className="mx-auto flex min-h-11 w-full max-w-page items-center px-6">
          <Wordmark className="text-title" />
        </div>
      </header>
      <main className="mx-auto w-full max-w-page flex-1">{children}</main>
    </div>
  );
}
