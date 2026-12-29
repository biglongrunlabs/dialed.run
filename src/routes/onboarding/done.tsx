import { createFileRoute } from "@tanstack/react-router";

import { requireSession } from "../../modules/auth/functions";
import { NowGoRun } from "../../modules/onboarding/components/NowGoRun";
import { completeOnboardingFn } from "../../modules/onboarding/functions";
import { tryAgainSearch } from "../../lib/strava-origin";
import { OnboardingShell, Page } from "../../ui";

/**
 * Screen P3, and the only place `onboarding_complete` flips. The write is
 * in the loader because arriving here is what finishing means. It is an
 * idempotent upsert, and `completeOnboarding` skips it when another site
 * sent the runner here (SA-L03).
 */
export const Route = createFileRoute("/onboarding/done")({
  // `again`: back from a refused Strava receipt's Try again (round 39 #66).
  validateSearch: tryAgainSearch,
  beforeLoad: ({ location }) => requireSession(location),
  loader: async () => {
    await completeOnboardingFn({ data: {} });
  },
  component: DonePage,
});

function DonePage() {
  const { again } = Route.useSearch();
  return (
    <OnboardingShell>
      <Page width="close">
        <NowGoRun shouldFocusOffer={again === true} />
      </Page>
    </OnboardingShell>
  );
}
