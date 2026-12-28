import { readFile } from "node:fs/promises";

import { PhotonImage } from "@cf-wasm/photon/node";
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
 * Puts the sample photo, a busy pattern, in local R2 under each of `keys`,
 * as an upload leaves a photo's file, for the specs whose rows name one.
 */
export async function putSamplePhotos(keys: readonly string[]): Promise<void> {
  const bytes = new Uint8Array(
    await readFile("test/fixtures/sample-photo.bin"),
  );
  await putPhotos(
    keys.map((key) => ({ key, bytes, contentType: "image/jpeg" })),
  );
}

const WIDTH = 800;
const HEIGHT = 1000;

/**
 * A made-up sky over a road, as bright as `light`: 1 is noon on snow and 0
 * is a night run. For what the app draws over a photo.
 */
export async function putRoadPhoto(key: string, light: number): Promise<void> {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let at = 0; at < WIDTH * HEIGHT; at += 1) {
    const down = Math.floor(at / WIDTH) / HEIGHT;
    const shade = down < 0.6 ? 1 - down / 4 : 0.7 - (down - 0.6) / 4;
    const level = 12 + light * 243 * shade;
    pixels.set([level * 0.94, level * 0.97, level, 255], at * 4);
  }
  const image = new PhotonImage(pixels, WIDTH, HEIGHT);
  try {
    const bytes = new Uint8Array(image.get_bytes_jpeg(90));
    await putPhotos([{ key, bytes, contentType: "image/jpeg" }]);
  } finally {
    image.free();
  }
}
