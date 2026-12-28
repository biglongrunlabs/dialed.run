import { createFileRoute, useRouter } from "@tanstack/react-router";

import { getSession } from "../../modules/auth/functions";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import {
  bellStateFn,
  viewerZoneFn,
} from "../../modules/notifications/functions";
import { SettingsSubPage } from "../../modules/onboarding/components/SettingsSubPage";
import { BlockedRunners } from "../../modules/safety/reports/components/BlockedRunners";
import {
  blockedRunnersQuery,
  unblockRunnerAction,
} from "../../modules/safety/functions";
import { requireSignedIn } from "../../modules/feed/client";

export const Route = createFileRoute("/safety/blocked")({
  beforeLoad: async ({ location }) => {
    requireSignedIn(await getSession(), location);
  },
  loader: async () => {
    const [{ blocked }, bell, viewer] = await Promise.all([
      blockedRunnersQuery(),
      bellStateFn(),
      viewerZoneFn(),
    ]);
    return { blocked, bell, viewer };
  },
  component: BlockedPage,
});

function BlockedPage() {
  const { blocked, bell, viewer } = Route.useLoaderData();
  const router = useRouter();

  return (
    <BelledLayout {...bell}>
      <SettingsSubPage title="Blocked runners">
        <BlockedRunners
          blocked={blocked}
          unblock={unblockRunnerAction}
          onStale={() => void router.invalidate()}
          viewer={viewer}
        />
      </SettingsSubPage>
    </BelledLayout>
  );
}
