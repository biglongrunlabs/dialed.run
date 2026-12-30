import { createFileRoute } from "@tanstack/react-router";

import { usernameQuery } from "../modules/account/functions";
import { Landing } from "../modules/auth/components/Landing";
import { getSession } from "../modules/auth/functions";
import { openAfreshUnlessSame } from "../lib/browser/page-account";
import { signedInOnly } from "../modules/auth/client";
import { startOnboardingIfNeeded } from "../modules/onboarding/client";
import { NotificationBell } from "../modules/notifications/components/NotificationBell";
import { bellStateFn } from "../modules/notifications/functions";
import { requiresOnboardingQuery } from "../modules/onboarding/functions";

/**
 * The landing page, and the door into onboarding (R-52).
 *
 * A signed-in runner who has not finished onboarding is sent to O1 from
 * here, not only at signup: every step past O1 is skippable, so bailing
 * has to be recoverable. A signed-out visitor is never redirected. The
 * root route has already sent a runner with no handle to O0.
 */
export const Route = createFileRoute("/")({
  loader: {
    // This page has two faces, so one kept from before a log-in or a log-out
    // is never drawn while the answer is on its way (#2452).
    staleReloadMode: "blocking",
    handler: async ({ cause, location, parentMatchPromise }) => {
      const [session, isUnfinished] = await Promise.all([
        getSession(),
        requiresOnboardingQuery(),
      ]);
      await openAfreshUnlessSame(
        { email: session?.user.email },
        {
          rootMatch: await parentMatchPromise,
          href: location.href,
          cause,
          isInBrowser: typeof document !== "undefined",
        },
      );
      startOnboardingIfNeeded(isUnfinished);
      // Signed in, the landing's first row names who, and ends in the bell
      // (R57·271).
      const viewer = await signedInOnly(session, async () => {
        const [{ username }, bell] = await Promise.all([
          usernameQuery(),
          bellStateFn(),
        ]);
        return { username, bell };
      });
      return { viewer };
    },
  },
  component: Home,
});

function Home() {
  const { viewer } = Route.useLoaderData();
  return <Landing viewer={viewer} Bell={NotificationBell} />;
}
