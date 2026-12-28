import { createFileRoute } from "@tanstack/react-router";

import { requireSession } from "../../modules/auth/functions";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import { bellStateFn } from "../../modules/notifications/functions";
import { StravaCallbackResult } from "../../modules/runs/strava/components/StravaCallbackResult";
import {
  completeStravaConnectFn,
  getStravaStatusFn,
} from "../../modules/runs/functions";
import { stravaCallbackSearch } from "../../modules/runs/client";

/**
Strava redirects here after the user approves (or denies) the connection.
The loader completes the exchange server-side so the code is a one-shot —
no button, no client state to get out of sync (design doc 102 §6).
*/
export const Route = createFileRoute("/runs/strava-callback")({
  validateSearch: stravaCallbackSearch,
  loaderDeps: ({ search }) => ({ ...search }),
  beforeLoad: ({ location }) => requireSession(location),
  loader: async ({ deps }) => {
    const [{ result, from }, bell] = await Promise.all([
      completeStravaConnectFn({ data: deps }),
      bellStateFn(),
    ]);
    const { configured } = await getStravaStatusFn();
    return { result, from, configured, bell };
  },
  component: StravaCallbackPage,
});

function StravaCallbackPage() {
  const { result, from, configured, bell } = Route.useLoaderData();
  return (
    <BelledLayout {...bell}>
      <StravaCallbackResult
        result={result}
        from={from}
        configured={configured}
      />
    </BelledLayout>
  );
}
