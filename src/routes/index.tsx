import { createFileRoute } from "@tanstack/react-router";

import { usernameQuery } from "../modules/account/functions";
import { Landing } from "../modules/auth/components/Landing";
import { getSession } from "../modules/auth/functions";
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
  loader: async () => {
    const [session, isUnfinished] = await Promise.all([
      getSession(),
      requiresOnboardingQuery(),
    ]);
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
  component: Home,
});

function Home() {
  const { viewer } = Route.useLoaderData();
  return <Landing viewer={viewer} Bell={NotificationBell} />;
}
