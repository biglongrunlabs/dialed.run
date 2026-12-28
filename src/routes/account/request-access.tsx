import { createFileRoute } from "@tanstack/react-router";

import { RequestAccess } from "../../modules/account/access/components/RequestAccess";
import {
  requestAccessFn,
  turnstileSiteKeyQuery,
} from "../../modules/account/functions";

/**
 * Request access: "No code?" on the sign-up form opens this.
 */
export const Route = createFileRoute("/account/request-access")({
  loader: async () => turnstileSiteKeyQuery(),
  component: RequestAccessPage,
});

function RequestAccessPage() {
  const { siteKey } = Route.useLoaderData();
  return <RequestAccess siteKey={siteKey} request={requestAccessFn} />;
}
