import type { Units } from "../../../lib/contracts";
import { measuredLine } from "../../../lib/contracts/measures";
import type { Conditions } from "../../../lib/contracts";

/**
 * The second cell of a post's run strip, `TEMP · CONDITION`. With no
 * conditions it is INDOOR if the run says so, otherwise absent, never "—".
 * Conditions win over the indoor flag.
 */
export type StripConditions =
  | { kind: "conditions"; shown: string; said: string }
  | { kind: "indoor" }
  | undefined;

export function stripConditions(
  conditions: Conditions | undefined,
  isIndoor: boolean,
  units: Units,
): StripConditions {
  if (conditions !== undefined) {
    return {
      kind: "conditions",
      ...measuredLine(
        [
          [
            {
              kind: "range",
              minC: conditions.span.minTempC,
              maxC: conditions.span.maxTempC,
            },
          ],
          [{ kind: "word", word: conditions.condition }],
        ],
        units,
      ),
    };
  }
  return isIndoor ? { kind: "indoor" } : undefined;
}

/**
 * Whether these conditions are Visual Crossing's reading — the data its
 * licence says to credit "near the data, with a clickable link" (audit
 * §1.8, FEED-8). A band a runner set in R2b is theirs, not the provider's,
 * so it carries no credit; no conditions at all carry nothing to credit.
 */
export function isProvidersReading(
  conditions: { source: string } | undefined,
): boolean {
  return conditions?.source === "visualcrossing";
}
