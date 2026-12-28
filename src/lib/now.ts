/**
 * The current time as whole unix seconds, the unit every timestamp column in
 * `src/db/schema*.ts` stores.
 *
 * `floor`, not `round`: a timestamp must never name a second that has not
 * happened yet, or a row can be created "after" a sweep that then skips it.
 */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
