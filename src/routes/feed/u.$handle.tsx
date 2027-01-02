import { createFileRoute } from "@tanstack/react-router";

import { viewerContext } from "../../modules/auth/client";
import { getSession } from "../../modules/auth/functions";
import { RunnerAtHandle } from "../../modules/feed/following/components/RunnerAtHandle";
import {
  followAction,
  profileAtHandleQuery,
  runnerHandleQuery,
  unfollowAction,
} from "../../modules/feed/functions";
import {
  noindexHead,
  orHandlePage,
  profileReportSubject,
  toHandleWhenId,
} from "../../modules/feed/client";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import { bellStateFn } from "../../modules/notifications/functions";
import { ReportAffordance } from "../../modules/safety/reports/components/ReportAffordance";
import {
  blockRunnerAction,
  fileReportAction,
} from "../../modules/safety/functions";

/**
 * H, a runner's profile in the app: signed-in only, and noindex. The open
 * web's is `/@handle` (D-154). The segment may also be a runner's id, which
 * redirects to the handle they hold now, never from an old handle (D-56).
 * A handle is at most 20 characters, so it never reads as an id.
 */
export const Route = createFileRoute("/feed/u/$handle")({
  head: noindexHead,
  beforeLoad: async ({ params, location }) => {
    const context = await viewerContext(getSession, location);
    await toHandleWhenId(params.handle, (userId) =>
      runnerHandleQuery({ data: { userId } }),
    );
    return context;
  },
  loader: async ({ params, context }) => {
    const [found, bell] = await Promise.all([
      profileAtHandleQuery({ data: { handle: params.handle } }),
      bellStateFn(),
    ]);
    return { found: orHandlePage(found), viewerId: context.viewerId, bell };
  },
  component: HandlePage,
});

function HandlePage() {
  const { found, viewerId, bell } = Route.useLoaderData();

  return (
    <BelledLayout {...bell}>
      <RunnerAtHandle
        found={found}
        follow={followAction}
        unfollow={unfollowAction}
        reportAffordanceFor={(profile) => (
          <ReportAffordance
            subject={profileReportSubject(profile)}
            viewerId={viewerId}
            fileReport={fileReportAction}
            blockRunner={blockRunnerAction}
          />
        )}
      />
    </BelledLayout>
  );
}
