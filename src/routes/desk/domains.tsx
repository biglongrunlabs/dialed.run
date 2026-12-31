import { createFileRoute } from "@tanstack/react-router";

import { DeskPage } from "../../modules/ops/desk/components/DeskPage";
import { DeskDomains } from "../../modules/safety/components/DeskDomains";
import {
  denyDomainAction,
  deskDomainsQuery,
  undenyDomainAction,
} from "../../modules/safety/functions";

/**
 * Desk · Denied domains. Behind `/desk`'s not-found gate like every page
 * under it; each server function checks again.
 */
export const Route = createFileRoute("/desk/domains")({
  loader: async () => deskDomainsQuery(),
  component: DomainsPage,
});

const ACTIONS = { deny: denyDomainAction, undeny: undenyDomainAction };

function DomainsPage() {
  return (
    <DeskPage current="domains">
      <DeskDomains domains={Route.useLoaderData()} actions={ACTIONS} />
    </DeskPage>
  );
}
