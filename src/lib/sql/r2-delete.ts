import { chunked } from "../chunked";

/**
The most keys one R2 delete takes.
*/
export const R2_DELETE_CAP = 1000;

/**
 * Delete these keys, a thousand at a time, with no call for none. R2 refuses a
 * delete of an empty list or of more than a thousand keys (error 10027), and
 * the local runtime accepts both, so every delete of a list goes through here.
 */
export async function deleteKeys(
  bucket: Pick<R2Bucket, "delete">,
  keys: readonly string[],
): Promise<void> {
  for (const chunk of chunked(keys, R2_DELETE_CAP)) await bucket.delete(chunk);
}
