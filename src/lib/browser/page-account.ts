import { z } from "zod";

import { loadInPlace } from "./open-afresh";
import { EMAIL_MAX_LENGTH, textUpTo } from "../sized";

/**
Who the server says is signed in: `email` is undefined for nobody.
*/
export type Who = Readonly<{ email?: string | undefined }>;

/**
 * Whether this page was loaded for `who`, by the root loader's answer
 * (`signedInQuery` with the theme), which is read once a page load.
 *
 * Parsed, because a match's loader data is `unknown` here. An open-web page
 * never asked, which its answer shows by having no theme (`lib/open-web`),
 * so it was loaded for nobody in particular.
 */
export function isPageOf(rootMatch: unknown, who: Who): boolean {
  const parsed = z
    .object({
      loaderData: z.object({
        theme: z.enum(["system", "light", "dark"]),
        email: textUpTo(EMAIL_MAX_LENGTH).optional(),
      }),
    })
    .safeParse(rootMatch);
  return parsed.success && parsed.data.loaderData.email === who.email;
}

/**
 * For a page whose loader has just heard who is signed in: when that is not
 * who this page was loaded for, load its address afresh. Otherwise nothing.
 * The address kept for log-in's email field stays: a session that ended
 * brings its runner to log-in through here, and log-in is about to use it.
 *
 * `isInBrowser` is the caller's to say; on the server every page is afresh.
 */
export async function openAfreshUnlessSame(
  who: Who,
  {
    rootMatch,
    href,
    cause,
    isInBrowser,
  }: Readonly<{
    rootMatch: unknown;
    /**
    The page being opened: its path and search.
    */
    href: string;
    cause: "enter" | "preload" | "stay";
    isInBrowser: boolean;
  }>,
): Promise<void> {
  if (!isInBrowser || cause === "preload" || isPageOf(rootMatch, who)) return;
  await loadInPlace(href);
}
