import type { JSX, ReactNode } from "react";

import { Mono } from "./Mono";

/**
 * The desk's two columns for a log step (A2, A3): inputs and the primary
 * action in the primary column, read-only context cards in `data-part="rail"`
 * beside it.
 *
 * Below `desk` the rail is not drawn. It never holds an input, a button or a
 * radio; the conformance harness checks this.
 *
 * Both tracks are fixed, so the group stays centred and its width never
 * follows its content.
 */
export function DeskSplit({
  rail,
  children,
}: Readonly<{ rail: ReactNode; children: ReactNode }>): JSX.Element {
  return (
    <div className="mx-auto flex w-full flex-col wide:mx-0 desk:mx-auto desk:grid desk:w-fit desk:grid-cols-[var(--container-column)_var(--container-aside)] desk:items-start desk:gap-x-6">
      {children}
      <div
        data-part="rail"
        className="hidden desk:flex desk:flex-col desk:gap-3 desk:py-6"
      >
        {rail}
      </div>
    </div>
  );
}

/**
 * One read-only card. `isHeading` sets the title in TYPE.heading and sentence
 * case rather than mono.
 */
export function RailCard({
  title,
  isHeading = false,
  children,
}: Readonly<{
  /**
  Words, or words drawn one way and said another (`Spoken`).
  */
  title: ReactNode;
  isHeading?: boolean;
  children: ReactNode;
}>): JSX.Element {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-hairline bg-panel p-4">
      {isHeading ? (
        <h2 className="m-0 font-display text-heading">{title}</h2>
      ) : (
        <h2 className="m-0">
          <Mono step="xs" className="text-label">
            {title}
          </Mono>
        </h2>
      )}
      {children}
    </section>
  );
}
