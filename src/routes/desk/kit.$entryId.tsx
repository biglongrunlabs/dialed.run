import { createFileRoute } from "@tanstack/react-router";

import { DeskPage } from "../../modules/ops/desk/components/DeskPage";
import { DeskKit } from "../../modules/safety/review/components/DeskKit";
import { deskKitQuery } from "../../modules/safety/functions";
import { kitOriginSchema } from "../../modules/safety/review/components/kit-origin";

/**
 * The Desk's view of a kit, opened from Review and removal requests. The
 * search names the row it was opened from, so the back link can return
 * there. Behind `/desk`'s not-found gate; the server function checks again.
 */
export const Route = createFileRoute("/desk/kit/$entryId")({
  validateSearch: kitOriginSchema,
  loader: async ({ params }) =>
    deskKitQuery({ data: { entryId: params.entryId } }),
  component: KitPage,
});

function KitPage() {
  return (
    <DeskPage current="review">
      <DeskKit kit={Route.useLoaderData()} origin={Route.useSearch()} />
    </DeskPage>
  );
}
