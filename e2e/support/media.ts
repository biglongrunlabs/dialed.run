import { readFile } from "node:fs/promises";

import { getPlatformProxy } from "wrangler";

import { serverOrigin } from "./server-origin";
import { putServerPhoto } from "./server-storage";

/**
 * A photo's file, and the key its row names it by.
 */
export interface StoredPhoto {
  readonly key: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
}

/**
 * Puts photos in local R2. Like `withLocalDb`, this runs in Node, never in
 * the Worker, and goes through the server under test when there is one: R2
 * keeps its index in SQLite too, behind the same lock.
 */
export async function putPhotos(photos: readonly StoredPhoto[]): Promise<void> {
  const origin = serverOrigin();
  if (origin !== undefined) {
    for (const { key, bytes, contentType } of photos) {
      await putServerPhoto(origin, key, bytes, contentType);
    }
    return;
  }
  const media = await getPlatformProxy<Env>();
  try {
    for (const { key, bytes, contentType } of photos) {
      await media.env.MEDIA.put(key, bytes, { httpMetadata: { contentType } });
    }
  } finally {
    await media.dispose();
  }
}

/**
 * Puts the sample photo in local R2 under each of `keys`, as an upload
 * leaves a photo's file, for the specs whose rows name one.
 */
export async function putSamplePhotos(keys: readonly string[]): Promise<void> {
  const bytes = new Uint8Array(
    await readFile("test/fixtures/sample-photo.bin"),
  );
  await putPhotos(
    keys.map((key) => ({ key, bytes, contentType: "image/jpeg" })),
  );
}
