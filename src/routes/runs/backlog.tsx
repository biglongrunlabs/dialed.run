import { createFileRoute } from "@tanstack/react-router";

import { requireSession } from "../../modules/auth/functions";
import {
  judgeBacklogKitAction,
  saveBacklogRowAction,
  verdictBacklogQuery,
  viewerUnitsQuery,
} from "../../modules/feed/functions";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import { bellStateFn } from "../../modules/notifications/functions";
import { VerdictBacklog } from "../../modules/runs/components/VerdictBacklog";

/**
 * DS2, the verdict backlog, reached from "Clear the queue" on the feed.
 * Whether the queue is worth opening is `isBacklogWorthOpening`, asked
 * where the link is drawn, so a typed URL with one row shows that row
 * rather than bouncing the runner.
 */
export const Route = createFileRoute("/runs/backlog")({
  staticData: { title: "Needs a verdict" },
  beforeLoad: ({ location }) => requireSession(location),
  loader: async () => ({
    backlog: await verdictBacklogQuery(),
    units: await viewerUnitsQuery(),
    bell: await bellStateFn(),
  }),
  component: VerdictBacklogPage,
});

function VerdictBacklogPage() {
  const { backlog, units, bell } = Route.useLoaderData();

  return (
    <BelledLayout {...bell}>
      <VerdictBacklog
        rows={backlog.rows}
        runnerZone={backlog.runnerZone}
        units={units}
        saveRow={saveBacklogRowAction}
        judgeKit={judgeBacklogKitAction}
      />
    </BelledLayout>
  );
}
