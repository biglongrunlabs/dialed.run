/**
 * The document head every page starts from; a page's own meta of the same
 * name replaces it. Imports nothing but `lib`, because a route imports it
 * and a route is in the client bundle.
 *
 * **`robots` is `noindex` for the whole site** until the public launch
 * (D-53); a page that may be indexed says so in its own meta.
 */

import { PUBLIC_ORIGIN } from "../../../../lib/public-origin";

const TITLE = "dialed.run";
/**
 * The default card's own line (round 31 #6, D-107), which is the hero's.
 */
const DESCRIPTION = "Wear what worked.";

export const SITE_META = [
  { name: "description", content: DESCRIPTION },
  // The whole site, until the public launch (D-53). robots.txt covers only
  // the `/feed/` profile, entry and photo paths.
  { name: "robots", content: "noindex" },
  // `--night-run`, the icon tile's ink. A meta tag cannot read a CSS
  // variable; test/ops/theme-colour.node.test.ts pins this to tokens.css.
  { name: "theme-color", content: "#0B0B0E" },
  { property: "og:site_name", content: TITLE },
  { property: "og:title", content: TITLE },
  { property: "og:description", content: DESCRIPTION },
  { property: "og:type", content: "website" },
  { property: "og:image", content: `${PUBLIC_ORIGIN}/og/default` },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { name: "twitter:card", content: "summary_large_image" },
] as const;

export const SITE_LINKS = [
  { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/manifest.webmanifest" },
] as const;
