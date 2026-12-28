import type { JSX, ReactNode } from "react";

import { SignedOutLayout } from "./Layout";
import { Mono } from "./Mono";

/**
 * A signed-out receipt: its title takes the panel's heading in place of the
 * form's (R55·181), so there is one headline.
 */
export function SignedOutReceipt({
  kicker,
  title,
  children,
}: Readonly<{
  kicker: string;
  title: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <SignedOutPanel
      heading={title}
      notice={
        <Mono step="xs" className="text-dialed-text">
          {kicker}
        </Mono>
      }
    >
      <div data-part="receipt" className="flex flex-col gap-5">
        {children}
      </div>
    </SignedOutPanel>
  );
}

/**
 * The signed-out panel, for auth and for the pages an email link opens. It is
 * top-aligned and never vertically centred: centring jumps when a band
 * appears. The conformance specs find it by its `data-part`.
 */
export function SignedOutPanel({
  heading,
  notice,
  intoApp,
  children,
}: Readonly<{
  heading: string;
  /**
  The bar's right side, for a page a logged-in runner sees in this frame:
  "Logged in" in place of Log in and Request access (R58·267).
  */
  intoApp?: ReactNode;
  /**
  What sits above the heading: Au7's notice, a landing's kicker.
  */
  notice?: ReactNode;
  children: ReactNode;
}>): JSX.Element {
  return (
    <SignedOutLayout intoApp={intoApp}>
      {/* The frame's gutter, 20 then 24 (R55·174, 176), so the title
          starts under the wordmark and over the footer's links (#698
          R2-AUTH-03). */}
      {/* A fill context, as the drawer is (R58·266): its buttons span the
          column at every width rather than hugging from 720 (`form.tsx`'s
          width rule reads the slot). */}
      <main
        data-part="panel"
        data-slot="signed-out-panel"
        className="mx-auto flex w-full max-w-panel flex-col gap-7 px-5 pt-12 pb-12 wide:px-6 wide:pt-14"
      >
        <div data-part="header" className="flex flex-col gap-5">
          {notice}
          <h1 className="m-0 font-display text-display uppercase">{heading}</h1>
        </div>
        {children}
      </main>
    </SignedOutLayout>
  );
}
