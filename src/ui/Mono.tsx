import type { ReactNode } from "react";

/**
 * Which rung of the mono ramp (`design/tokens.js` MONO).
 */
export type MonoStep = "xs" | "sm" | "md" | "lg";

/**
 * The size utility carries the step's line-height and tracking; case is
 * written out. Uppercase at `xs` and `sm` only: `md` and `lg` sit in prose and
 * the data strip, where capitals would shout.
 *
 * For mono that cannot be `Mono`'s span: a link, a button, a field, a
 * paragraph. Outside `src/ui`, lint bars `font-mono` in a class string.
 */
export const MONO_CLASS: Readonly<Record<MonoStep, string>> = {
  xs: "font-mono text-mono-xs uppercase",
  sm: "font-mono text-mono-sm uppercase",
  md: "font-mono text-mono-md",
  lg: "font-mono text-mono-lg",
};

/**
 * The ramp in the text's own case, for a mono value that must not shout:
 * a field a runner types into, a handle (never shouted, G-19), a Desk head
 * whose kind and tag take `uppercase` in spans of their own. Read from
 * `MONO_CLASS`, less its case, so the two cannot drift.
 */
export const MONO_CASED_CLASS: Readonly<Record<MonoStep, string>> = {
  xs: casedOf(MONO_CLASS.xs),
  sm: casedOf(MONO_CLASS.sm),
  md: casedOf(MONO_CLASS.md),
  lg: casedOf(MONO_CLASS.lg),
};

function casedOf(stepClass: string): string {
  return stepClass.replace(" uppercase", "");
}

/**
 * IBM Plex Mono for measured values (pace, distance, weather, timestamps, wear
 * counts): mono is the tell that a number came from a sensor, not a person.
 * The default `sm` keeps `Bracketed` uppercase.
 */
export function Mono({
  step = "sm",
  children,
  className,
  id,
  isUnheard = false,
}: Readonly<{
  step?: MonoStep | undefined;
  children: ReactNode;
  className?: string | undefined;
  /**
  For a line a control names as its description, as `FileWell`'s kicker.
  */
  id?: string | undefined;
  /**
   * Drawn for the eye only, because the screen's status region already
   * says it (`OutcomeTag`).
   */
  isUnheard?: boolean | undefined;
}>) {
  const stepClass = MONO_CLASS[step];
  return (
    <span
      id={id}
      aria-hidden={isUnheard ? true : undefined}
      className={className ? `${stepClass} ${className}` : stepClass}
    >
      {children}
    </span>
  );
}
