import { readFile } from "node:fs/promises";

import { PhotonImage } from "@cf-wasm/photon/node";
import { getPlatformProxy } from "wrangler";

/**
 * Puts each photo in local R2 under its key, as an upload leaves a photo's
 * file, for the specs whose rows name one. Like `withLocalDb`, this runs in
 * Node against the dev server's own local state, never in the Worker.
 */
async function putPhotos(
  photos: ReadonlyMap<string, Uint8Array>,
): Promise<void> {
  const media = await getPlatformProxy<Env>();
  try {
    for (const [key, photo] of photos) {
      await media.env.MEDIA.put(key, photo, {
        httpMetadata: { contentType: "image/jpeg" },
      });
    }
  } finally {
    await media.dispose();
  }
}

/**
The sample photo, a busy pattern, under each of `keys`.
*/
export async function putSamplePhotos(keys: readonly string[]): Promise<void> {
  const photo = await readFile("test/fixtures/sample-photo.bin");
  await putPhotos(new Map(keys.map((key) => [key, photo])));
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
    await putPhotos(new Map([[key, image.get_bytes_jpeg(90)]]));
  } finally {
    image.free();
  }
}
