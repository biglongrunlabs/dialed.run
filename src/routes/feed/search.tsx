import { createFileRoute } from "@tanstack/react-router";

import { getSession } from "../../modules/auth/functions";
import { RunnerSearch } from "../../modules/feed/following/components/RunnerSearch";
import {
  followAction,
  searchQuery,
  unfollowAction,
} from "../../modules/feed/functions";
import { requireSignedIn } from "../../modules/feed/client";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import { withBell } from "../../modules/notifications/client";
import {
  bellStateFn,
  viewerZoneFn,
} from "../../modules/notifications/functions";

export const Route = createFileRoute("/feed/search")({
  staticData: { title: "Find a runner" },
  beforeLoad: async ({ location }) => {
    requireSignedIn(await getSession(), location);
  },
  loader: async () => withBell(viewerZoneFn(), bellStateFn()),
  component: SearchPage,
});

function SearchPage() {
  const { data: viewer, bell } = Route.useLoaderData();

  return (
    <BelledLayout {...bell}>
      <RunnerSearch
        search={searchQuery}
        viewer={viewer}
        follow={followAction}
        unfollow={unfollowAction}
      />
    </BelledLayout>
  );
}
