/**
 * Where an uploaded run file lives in `IMPORTS`:
 * `imports/{userId}/{importId}.{ext}`.
 *
 * In `lib/` because `runs`, `account` and the outbox all spell the prefix and
 * none may import the others. No bucket rule expires these files: one that was
 * read goes once its run is in the log (D-116), a failed import's after 30
 * days, and all of a runner's with their account.
 */

/**
Every run file one runner has uploaded, under one prefix.
*/
export function importFilePrefix(userId: string): string {
  return `imports/${userId}/`;
}

export function importFileKeyFor(
  userId: string,
  importId: string,
  extension: string,
): string {
  return `${importFilePrefix(userId)}${importId}.${extension}`;
}
