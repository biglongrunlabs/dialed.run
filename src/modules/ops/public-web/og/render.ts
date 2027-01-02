/**
 * Rendering a share card to PNG in the Worker with `@cf-wasm/og` (satori for
 * layout, resvg for paint; D-51), and caching it. The library is imported
 * inside the render, so its WebAssembly is compiled by the first card
 * request and not by every isolate.
 */
import type { JSX } from "react";

import { env } from "../../../../env";
import { captureException } from "../../sentry";
import {
  cardAssetLoader,
  cardFaces,
  type AssetStore,
  type CardAssetCache,
  type CardFace,
} from "./card-assets";
import faceTable from "./card-faces.json";
import archivo400 from "./fonts/archivo-400.woff.bin";
import archivo600 from "./fonts/archivo-600.woff.bin";
import archivoBlack from "./fonts/archivo-black-400.woff.bin";
import plexMono400 from "./fonts/ibm-plex-mono-400.woff.bin";
import plexMono600 from "./fonts/ibm-plex-mono-600.woff.bin";
import { OG_HEIGHT, OG_WIDTH } from "./cards";

const FONTS = [
  { name: "Archivo", data: archivo400, weight: 400, style: "normal" },
  { name: "Archivo", data: archivo600, weight: 600, style: "normal" },
  { name: "Archivo Black", data: archivoBlack, weight: 400, style: "normal" },
  { name: "IBM Plex Mono", data: plexMono400, weight: 400, style: "normal" },
  { name: "IBM Plex Mono", data: plexMono600, weight: 600, style: "normal" },
] as const;

/**
 * The card's fonts, as a set of its own. Satori keeps the last few sets it
 * was given, by name and data, and adds each fallback face a card loads to
 * its set. With one set for every card, an isolate would hold every face it
 * ever read and draw a card with another card's faces. The last font is
 * there only to name the set.
 */
function cardFonts() {
  return [...FONTS, { ...FONTS[0], name: crypto.randomUUID() }];
}

/**
 * How long one fallback asset's read may take before the card is drawn
 * without it (law 4's timeout, for a binding read rather than a fetch).
 */
export const CARD_ASSET_TIMEOUT_MS = 2000;

/**
 * Where a card's fallback faces and emoji come from: `STATIC` and the
 * generated table, or a test's own.
 */
export interface CardAssets {
  readonly store: AssetStore;
  readonly faces: readonly CardFace[];
}

/**
 * The slices and emoji this isolate has read, kept across cards, one cache
 * a store. A built-in, so nothing is kept in a route's bundle for it, and
 * marked pure for the bundler (`.claude/rules/routes.md`).
 */
const assetCaches = /*#__PURE__*/ new WeakMap<AssetStore, CardAssetCache>();

function cacheFor(store: AssetStore): CardAssetCache {
  const cached = assetCaches.get(store);
  if (cached !== undefined) return cached;
  const made: CardAssetCache = new Map();
  assetCaches.set(store, made);
  return made;
}

function liveAssets(): CardAssets {
  return { store: env.STATIC, faces: cardFaces(faceTable) };
}

/**
 * A card is drawn with the bundled fonts, and a character none of them
 * has (another script, an emoji) is drawn from `STATIC` (#966,
 * `card-assets.ts`), with no request to anyone else. The loader always
 * answers, `[]` at worst: when it answers `undefined`, the library's own
 * loader runs, and that one fetches from a font CDN.
 */
function cardOptions(assets: CardAssets) {
  return {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts: cardFonts(),
    loadAdditionalAsset: cardAssetLoader({
      ...assets,
      timeoutMs: CARD_ASSET_TIMEOUT_MS,
      cache: cacheFor(assets.store),
      report: captureException,
    }),
  };
}

/**
 * A card as a PNG response — the library's default format, and the one
 * every social preview accepts (none takes an SVG `og:image`).
 */
export async function renderCard(card: JSX.Element): Promise<Response> {
  const { ImageResponse } = await import("@cf-wasm/og/workerd");
  return ImageResponse.async(card, cardOptions(liveAssets()));
}

/**
 * The same card as SVG, for a test: satori's output before paint, which is
 * where every size, colour and gap is written down.
 */
export async function renderCardSvg(
  card: JSX.Element,
  assets: CardAssets = liveAssets(),
): Promise<Response> {
  const { ImageResponse } = await import("@cf-wasm/og/workerd");
  return ImageResponse.async(card, { ...cardOptions(assets), format: "svg" });
}

/**
 * How long a rendered card is kept in the Worker's own cache. A public
 * kit's is a day: its key carries a digest of what it shows, so an edit is a
 * new key rather than a stale card, and whether the kit is still public is
 * read before this cache is asked.
 */
export const CARD_TTL_SECONDS = { default: 3600, entry: 86_400 } as const;

/**
The named cache the cards live in, apart from anything else cached.
*/
const CARD_CACHE = "og-cards";

/**
 * The key a card is cached under: its origin and path, and nothing else.
 * The query string is dropped, and so are the method and every header, so
 * `/og/default?1`, `?2`, … are one card rendered once — keyed on the raw
 * URL, each was a fresh render, and a render is the most CPU this Worker
 * spends on anything a stranger can ask for.
 */
export function cardCacheKey(request: Request): Request {
  const url = new URL(request.url);
  return new Request(`${url.origin}${url.pathname}`);
}

/**
 * The card for this request from the Worker's cache, rendering and storing
 * it on a miss. The cache is a best effort, so the TTLs are a ceiling on
 * work, not a guarantee of it: a miss renders, which is correct, only
 * slower.
 */
export async function cachedCard(
  request: Request,
  ttlSeconds: number,
  render: () => Promise<Response>,
): Promise<Response> {
  const key = cardCacheKey(request);
  const cache = await caches.open(CARD_CACHE);
  const hit = await cache.match(key);
  if (hit !== undefined) return hit;
  const rendered = await render();
  const response = new Response(rendered.body, rendered);
  response.headers.set(
    "Cache-Control",
    `public, max-age=${String(ttlSeconds)}`,
  );
  await cache.put(key, response.clone());
  return response;
}
