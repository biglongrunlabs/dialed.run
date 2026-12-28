/**
 * When an hour's weather may enter the shared cache. A file of its own, so
 * the tests' cache-row builder holds a seeded row to this same rule: the
 * e2e specs run in Node, where `./attach` cannot load (it reaches
 * `cloudflare:workers`).
 */
const HOUR_SECONDS = 60 * 60;

/**
 * How long after an hour ends its weather is final enough to cache (D-156).
 *
 * The cache is shared — every runner in the cell that hour reads the same
 * row — and it is never refreshed, so whatever the first fetch got is that
 * hour's weather for good, and the training signal the Call will learn
 * from. Visual Crossing answers for the current or just-finished hour with
 * a value that can still be partly forecast, blended in until its station
 * observations arrive. Two hours is the margin the owner accepted for
 * those to settle; a run saved sooner attaches the hours already settled
 * and the hourly retry cron fills the rest.
 */
const SETTLE_MARGIN_SECONDS = 2 * HOUR_SECONDS;

/**
 * When an hour's weather may be fetched: the hour's end, plus the margin.
 */
export function settlesAt(hourBucket: number): number {
  return (hourBucket + 1) * HOUR_SECONDS + SETTLE_MARGIN_SECONDS;
}
