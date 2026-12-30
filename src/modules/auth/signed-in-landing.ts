import { redirect } from "@tanstack/react-router";

import { openAfresh } from "../../lib/browser/open-afresh";
import { carriedWayBack } from "../../lib/return-path";
import { openAfreshUnlessSame } from "../../lib/browser/page-account";
import type { Who } from "../../lib/browser/page-account";

/**
 * Where a signed-in runner goes from log-in and sign-up, the one rule for
 * every way in (#2452): the way back they carried, or else onboarding when
 * it is unfinished, or else the feed. Never home, whose signed-in face is
 * one more press to the feed.
 *
 * `requiresOnboarding` is asked only when nothing was carried. When it
 * fails the runner goes to the feed: they are signed in, and home asks
 * again.
 */
async function signedInLanding(
  carried: unknown,
  requiresOnboarding: () => Promise<boolean>,
): Promise<string> {
  const wayBack = carriedWayBack(carried);
  if (wayBack !== undefined) return wayBack;
  try {
    return (await requiresOnboarding()) ? "/onboarding/calibrate" : "/feed";
  } catch {
    return "/feed";
  }
}

/**
 * Log-in's and sign-up's first decision (#1386): a runner already signed
 * in goes on (`signedInLanding`). Google's return with nothing carried
 * arrives here too (`googleReturn`).
 *
 * Every session that ended brings its runner here, so this is also where a
 * page loaded for somebody else is loaded afresh (`openAfreshUnlessSame`).
 *
 * **On arrival only**: a change of the page's own search asks nothing.
 */
export async function onIfSignedIn(
  ask: Readonly<{
    signedIn: () => Promise<Who & Readonly<{ signedIn: boolean }>>;
    requiresOnboarding: () => Promise<boolean>;
  }>,
  {
    cause,
    search,
    location,
    matches,
  }: Readonly<{
    cause: "enter" | "preload" | "stay";
    search: Readonly<{ redirect?: string | undefined }>;
    location: Readonly<{ href: string }>;
    /**
    The root's match first.
    */
    matches: readonly unknown[];
  }>,
  isInBrowser: boolean,
): Promise<void> {
  if (cause === "stay") return;
  const who = await ask.signedIn();
  await openAfreshUnlessSame(who, {
    rootMatch: matches[0],
    href: location.href,
    cause,
    isInBrowser,
  });
  if (!who.signedIn) return;
  redirect({
    href: await signedInLanding(search.redirect, ask.requiresOnboarding),
    throw: true,
  });
}

/**
 * The log-in form's success: on to where the runner goes
 * (`signedInLanding`), as a page load of its own (`openAfresh`) in log-in's
 * place, since Back to log-in would only send them on again.
 */
export async function goOnSignedIn(
  carried: unknown,
  requiresOnboarding: () => Promise<boolean>,
): Promise<never> {
  return openAfresh(await signedInLanding(carried, requiresOnboarding));
}
