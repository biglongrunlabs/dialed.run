import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { requireSession } from "../../modules/auth/functions";
import { CalibrateForm } from "../../modules/onboarding/components/CalibrateForm";
import {
  localeUnitsQuery,
  saveCalibrationFn,
  lookUpCityFn,
} from "../../modules/onboarding/functions";
import { geolocate } from "../../modules/onboarding/client";
import { OnboardingProgress, OnboardingShell, Page } from "../../ui";

/**
 * Screen O1. No `Layout`: onboarding is a flow rather than a tab, and a
 * tab bar here offers four ways out of a two-minute path. Each step wears
 * `OnboardingShell` instead: its `<main>`, under a bar with only the
 * wordmark.
 */
export const Route = createFileRoute("/onboarding/calibrate")({
  loader: async ({ location }) => {
    await requireSession(location);
    return { defaults: await localeUnitsQuery() };
  },
  component: CalibratePage,
});

function CalibratePage() {
  const { defaults } = Route.useLoaderData();
  const navigate = useNavigate();

  return (
    <OnboardingShell>
      <Page
        title="One question does most of the work"
        kicker={<OnboardingProgress at="city" />}
        width="step"
      >
        <CalibrateForm
          start={{ from: "locale", units: defaults }}
          locate={geolocate}
          lookUpCity={lookUpCityFn}
          saveCalibration={saveCalibrationFn}
          onSaved={() => navigate({ to: "/onboarding/taplist" })}
        />
      </Page>
    </OnboardingShell>
  );
}
