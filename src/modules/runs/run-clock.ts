import { viewerClockLabel } from "../../lib/dates";

/**
 * A run's start on its clock (`RunSummary.clockZone`): "6:04 AM", or
 * "6:04 AM UTC" with no zone, so an unmarked UTC time is never printed.
 */
export function runClockLabel(
  epochSeconds: number,
  clockZone: string | undefined,
): string {
  return viewerClockLabel(epochSeconds, { homeZone: clockZone });
}
