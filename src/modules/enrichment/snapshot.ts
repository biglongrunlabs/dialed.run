import type { drizzle } from "drizzle-orm/d1";

import { productSnapshots } from "../../db/schema-core";
import { env } from "../../env";
import { newUlid } from "../../lib/ids";

type Db = ReturnType<typeof drizzle>;

/**
The rungs a snapshot can record, read from the column rather than restated.
*/
type SnapshotRung = typeof productSnapshots.$inferInsert.rung;

/**
 * Permanent storage for the page a product was extracted from (D-31).
 * Links rot, and a better parser or model helps only pages we kept, so the
 * bytes are written *before* anything tries to understand them: a parser
 * that throws must not cost us the page. `MEDIA` is the no-expiry bucket.
 */
export function snapshotKey(productId: string, fetchedAt: number): string {
  return `products/${productId}/snapshot-${String(fetchedAt)}.html`;
}

/**
 * Put the page in R2. Called before parsing, and returns the key the row
 * will point at.
 */
export async function putSnapshot(
  productId: string,
  html: string,
  fetchedAt: number,
): Promise<string> {
  return putPage(snapshotKey(productId, fetchedAt), html);
}

/**
 * Where a link's read keeps the page it read (design 318), before any
 * product is named: its own prefix, so nothing that walks a product's
 * pages finds it, and a save that names the product records this key
 * against it rather than storing the page again.
 */
export function readSnapshotKey(readId: string, fetchedAt: number): string {
  return `link-reads/${readId}/snapshot-${String(fetchedAt)}.html`;
}

/**
The page at `key` in R2, and the key back.
*/
export async function putPage(key: string, html: string): Promise<string> {
  // Kept as text, not as a page (SA-M7): it is read back only as a string
  // (`readSnapshot`), so nothing gains from a type a browser renders.
  await env.MEDIA.put(key, html, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
  });
  return key;
}

/**
 * Record a stored page, with the rung the caller has so far; a product's
 * job passes `none` and sets the rung that won once the ladder has run.
 *
 * **Call it after the page is in R2.** Nothing spans R2 and D1 (law 8c), and
 * this order fails safely: an object with no row is an invisible orphan,
 * permanent because `MEDIA` has no expiry but only storage, where a row with
 * no object is a snapshot that lies about existing.
 */
export async function recordSnapshot(
  database: Db,
  input: {
    productId: string;
    url: string;
    r2Key: string;
    rung: SnapshotRung;
    fetchedAt: number;
  },
): Promise<string> {
  const id = newUlid();
  await database
    .insert(productSnapshots)
    .values({ id, ...input, url: snapshotAddress(input.url) });
  return id;
}

/**
 * The page's address as the row keeps it: its origin and path, never its
 * query or fragment. No rung needs more: `og.ts` reads the path, and the
 * model is told the origin and path (`promptAddress`).
 */
function snapshotAddress(url: string): string {
  const parsed = new URL(url);
  return parsed.origin + parsed.pathname;
}

/**
 * The page a snapshot row points at, or nothing when the object is missing.
 * Not an error to throw on: the row is written after the object, so a
 * missing one was removed from the bucket. A job fetches the page again;
 * `reextract` does nothing.
 */
export async function readSnapshot(r2Key: string): Promise<string | undefined> {
  const object = await env.MEDIA.get(r2Key);
  return object === null ? undefined : object.text();
}
