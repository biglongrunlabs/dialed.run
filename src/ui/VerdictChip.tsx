import type { JSX } from "react";

import { verdictScale } from "../lib/contracts/verdicts";
import { Mono } from "./Mono";
import { verdictHue } from "./verdict-hue";

/**
 * A run's verdict as a chip, drawn one way wherever it is a chip (R62·361.5). A
 * bare verdict word takes `verdictTextHue` instead.
 *
 * Uppercase comes from the mono step's CSS, so the accessible text stays in
 * normal case. No verdict and one off the scale both show nothing.
 *
 * `part` is for a screen that already names the chip's place.
 */
export function VerdictChip({
  verdict,
  part = "verdict-chip",
}: Readonly<{
  verdict: number | undefined;
  part?: "verdict-chip" | "verdict-badge" | undefined;
}>): JSX.Element | undefined {
  const step = verdictScale.find((each) => each.value === verdict);
  if (step === undefined) return;
  return (
    <span
      data-part={part}
      className={`shrink-0 rounded-pill border px-2 py-1 ${verdictHue(step.value)}`}
    >
      <VerdictLead />
      <Mono step="xs">{step.label}</Mono>
    </span>
  );
}

/**
 * Said before a verdict's word, never drawn: the pill and hue mark it as a
 * verdict, and heard beside the temperature "A bit warm" sounded like the
 * weather.
 */
export function VerdictLead(): JSX.Element {
  return <span className="sr-only">Verdict: </span>;
}
