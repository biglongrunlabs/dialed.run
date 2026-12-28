import type { JSX } from "react";

import { linkDomainOf } from "../lib/domain";

import { Mono } from "./Mono";

/**
 * A product link a stranger typed.
 *
 * - `ugc` says a runner wrote it; `nofollow` stops a closet being an SEO
 *   donation.
 * - It opens in the same tab, so there is no `window.opener` to withhold.
 * - The bare domain is always shown: the text is a stranger's, and the host is
 *   the part of a URL that says who is on the other end.
 * - It opens through `/out`, which counts the open. The route takes the
 *   garment, never a URL, and the printed domain as `d`, so it opens nothing
 *   whose domain is not the one printed.
 */
export function ProductLink({
  url,
  garmentId,
  label,
}: Readonly<{
  /**
   * `undefined`, a named piece with no link, draws the label alone. `null`
   * draws nothing.
   */
  url: string | null | undefined;
  /**
  The garment whose link this is: `/out` opens its stored link.
  */
  garmentId: string;
  /**
  What the link says. A product name, typically — and it is UGC.
  */
  label: string;
}>): JSX.Element | undefined {
  if (url === null) return undefined;
  const domain = linkDomainOf(url);

  if (domain === undefined) {
    // No anchor: not a readable https URL, or a page of the app's own, which
    // the printed domain would vouch for.
    return <span>{label}</span>;
  }

  // `/out` opens the garment's stored link, this same string, after the
  // same read that let it reach this page: so it prints one place and
  // opens that place.
  return (
    <span className="inline-flex flex-wrap items-baseline gap-2">
      <a
        data-target="inline"
        href={`/out/g_${garmentId}?d=${encodeURIComponent(domain)}`}
        rel="ugc nofollow"
        className="underline underline-offset-4"
      >
        {label}
      </a>
      <Mono step="md" className="text-quiet">
        {domain}
      </Mono>
    </span>
  );
}
