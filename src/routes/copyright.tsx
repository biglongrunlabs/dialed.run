import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "../modules/account/terms/components/LegalPage";
import { legalPageLoader } from "../modules/account/functions";
import { NotificationBell } from "../modules/notifications/components/NotificationBell";

/**
 * The copyright notice from `docs/legal/copyright.md`, for anyone, signed
 * in or not. X1 until the owner marks the text published
 * (`account/terms/legal.ts`); the links show meanwhile (D-81).
 */
export const Route = createFileRoute("/copyright")({
  loader: () => legalPageLoader("copyright"),
  component: () => (
    <LegalPage
      {...Route.useLoaderData()}
      slug="copyright"
      bell={NotificationBell}
    />
  ),
});
