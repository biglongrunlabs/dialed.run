import { marketingHost } from "./marketing";

/**
 * Reading a product link's domain. In `lib/` because a component cannot import
 * the denylist, which reaches D1, and a second copy could show a denied domain
 * as allowed.
 */
/**
 * The host of a URL, lowercased and without a leading `www.`, or `undefined`
 * when the string is not a parseable https URL.
 *
 * **`www.` is stripped** because a denylist entry for `example.com` should
 * catch `www.example.com`. Other subdomains stay: those are different sites.
 *
 * A bad or non-https stored value reads as "no domain" rather than taking the
 * page down. So does an absent URL: `String(undefined)` is not a URL, so it
 * leaves by the same `catch` and needs no check.
 */
export function domainOf(url: string | undefined): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(String(url));
  } catch {
    return undefined;
  }
  return parsed.protocol === "https:" ? siteOf(parsed.hostname) : undefined;
}

/**
 * A host as one site: lower case, without the DNS root's trailing dot
 * (`shop.example.` is `shop.example` to every browser, SA-L04), and
 * without a leading `www.`. `domainOf` and the denylist's typed domains
 * both go through it, so the two can only ever agree.
 */
export function siteOf(host: string): string {
  const bare = withoutRootDot(host.toLowerCase());
  return bare.startsWith("www.") ? bare.slice(4) : bare;
}

/**
 * A host without the one trailing dot that names the DNS root. One, not
 * every: only one is meaningful, and slicing needs no pattern to run.
 */
export function withoutRootDot(host: string): string {
  return host.endsWith(".") ? host.slice(0, -1) : host;
}

/**
 * SA-L14: whether a hostname is the app's own, `dialed.run` or any host
 * under it (D-99 puts the app on a subdomain). A trailing dot names the
 * same host, so it is dropped before comparing.
 */
export function isOwnHost(hostname: string): boolean {
  let host = hostname.toLowerCase();
  while (host.endsWith(".")) host = host.slice(0, -1);
  return host === marketingHost() || host.endsWith(`.${marketingHost()}`);
}

/**
 * The domain a product link is shown with, or `undefined` when it is not
 * one to draw as a link: not a parseable https URL, or a page of the app's
 * own, which the printed domain would vouch for rather than warn about.
 * What a reader is shown; the denylist keeps reading `domainOf`.
 */
export function linkDomainOf(url: string | undefined): string | undefined {
  const domain = domainOf(url);
  return domain === undefined || isOwnHost(domain) ? undefined : domain;
}

/**
 * The site an operator means by what they typed into the denylist
 * (#1166): the domain of an https link, or a bare host as `siteOf` shapes
 * it. The Desk's form shows it in the confirm and `denyDomain` stores it,
 * so the operator confirms the row that will be written, not their
 * keystrokes.
 */
export function typedSite(value: string): string {
  return domainOf(value) ?? siteOf(value.trim());
}

/**
 * Whether `typedSite` found a site worth a denylist row: two or more labels
 * of letters, digits, hyphens and underscores, which is what it leaves of a
 * real host. Not an `http:` link, a path or a lone TLD, which it leaves as
 * typed. The underscore because a product link may carry one
 * (`shop_one.hosting.example`), and the Desk must be able to deny that host
 * alone.
 */
export function isSiteName(site: string): boolean {
  return /^[\w-]+(?:\.[\w-]+)+$/u.test(site);
}
