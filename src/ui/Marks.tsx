import type { JSX } from "react";

import type { VerdictCoverage } from "../lib/contracts";

/**
 * The two encoding channels. Coverage is ordinal, so ink density says it and
 * hue never does; verdict is a direction around a centre, which density cannot
 * say, so it takes position and hue.
 */

/**
How much is known about a band. Ordinal, and never a hue. The contract's
union, not a second copy of it (R-190).
*/
export type CoverageLevel = VerdictCoverage;

const COVERAGE_FILL: Readonly<Record<CoverageLevel, string>> = {
  covered: "ink-covered",
  partial: "ink-partial",
  unknown: "ink-unknown",
};

/**
 * A coverage swatch: solid, 135° hatch, or hairline. Decorative: every caller
 * says the level in words beside it, so a reader is not told twice.
 */
export function CoverageMark({
  level,
  size = "swatch",
}: Readonly<{
  level: CoverageLevel;
  /**
   * `swatch` sits beside a word; `cell` fills its track; `key` is a 12 square.
   */
  size?: keyof typeof COVERAGE_SIZE;
}>): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-coverage={level}
      className={`${COVERAGE_SIZE[size]} rounded-none ${COVERAGE_FILL[level]}`}
    />
  );
}

const COVERAGE_SIZE = {
  swatch: "inline-block h-3 w-8 shrink-0",
  cell: "block h-7 w-full",
  key: "inline-block size-3 shrink-0",
} as const;

/**
How a band was called. A direction around a centre, so hue may carry it.
*/
export type VerdictKind = "cold" | "dialed" | "warm";

/**
 * Cold left, dialed centre, warm right — under-, on-, over-dressed.
 *
 * Left-to-right because that is the order the thermometer runs in and the
 * order the scale is written in (`verdictScale`, −2 to +2).
 */
const SLOTS: readonly VerdictKind[] = ["cold", "dialed", "warm"];

const EMPTY_SLOT = "border border-hairline-2";

const VERDICT_INK: Readonly<Record<VerdictKind, string>> = {
  cold: "bg-action",
  dialed: "bg-teal",
  // Full-strength grey, never a tint: opacity never encodes meaning (§AB rule
  // 04).
  warm: "bg-quiet",
};

/**
 * The three-slot verdict mark: the filled slot's position carries the meaning
 * and hue repeats it, so it never rests on colour alone. Decorative: every
 * caller names the verdict in words beside it.
 */
export function VerdictMark({
  kind,
}: Readonly<{ kind: VerdictKind }>): JSX.Element {
  return (
    // An empty slot is outlined, so the filled one's position can be read.
    <span aria-hidden="true" data-verdict={kind} className="flex gap-0.5">
      {SLOTS.map((slot) => (
        <span
          key={slot}
          className={`inline-block size-4 ${
            slot === kind ? VERDICT_INK[kind] : EMPTY_SLOT
          }`}
        />
      ))}
    </span>
  );
}
