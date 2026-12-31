/**
 * When A1 asks again how an upload is getting on, and when it stops. Apart
 * from the component so it is tested without timers or a rendered screen.
 */
const POLL_INTERVAL_MS = 2000;

/**
 * Give up polling after two minutes, so an import wedged in `processing` does
 * not leave a tab polling forever. Recovery is the queue's retries and the
 * DLQ, not the browser.
 */
const POLL_BUDGET_MS = 120_000;
const MAX_POLLS = POLL_BUDGET_MS / POLL_INTERVAL_MS;

/**
 * When A1 says it is slow. Polling carries on behind the band, so a parse
 * that lands late still lands.
 */
export const STALL_AFTER_MS = 20_000;

interface RunProgress {
  weatherStatus: string;
  indoor: boolean;
  isWeatherUnread: boolean;
}

/**
What of an import's outcome the policy reads.
*/
interface Progress {
  status: string;
  run?: RunProgress | undefined;
}

/**
 * Whether a run's weather can still change under the card: it is being
 * asked for, or it could not be read just now. An indoor run has none.
 */
function isWeatherOwed(run: RunProgress | undefined): boolean {
  return (
    run !== undefined &&
    (run.weatherStatus === "pending" || (run.isWeatherUnread && !run.indoor))
  );
}

/**
 * Whether there is more to wait for: the file, or the run's weather. No
 * answer yet counts as more: it is what a first poll that failed leaves
 * behind, and one dropped request must not end the polling.
 */
function isUnsettled(progress: Progress | undefined): boolean {
  return (
    progress === undefined ||
    isReading(progress.status) ||
    (progress.status === "done" && isWeatherOwed(progress.run))
  );
}

/**
 * Milliseconds until the next poll, or **0 meaning stop**. 0 is what
 * react-query wants too — it schedules only for a positive number — so the
 * caller passes it through rather than converting it.
 */
export function importPollIntervalMs(
  progress: Progress | undefined,
  pollCount: number,
): number {
  return isUnsettled(progress) && pollCount < MAX_POLLS ? POLL_INTERVAL_MS : 0;
}

export function isReading(status: string | undefined): boolean {
  return status === "pending" || status === "processing";
}
