import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "../modules/account/terms/components/LegalPage";
import { legalPageLoader } from "../modules/account/functions";
import { NotificationBell } from "../modules/notifications/components/NotificationBell";

/**
 * The terms of service from `docs/legal/terms.md`, for anyone, signed in
 * or not. X1 until the owner marks the text published
 * (`account/terms/legal.ts`); the links show meanwhile (D-81).
 */
export const Route = createFileRoute("/terms")({
  loader: () => legalPageLoader("terms"),
  component: () => (
    <LegalPage
      {...Route.useLoaderData()}
      slug="terms"
      bell={NotificationBell}
    />
  ),
});
