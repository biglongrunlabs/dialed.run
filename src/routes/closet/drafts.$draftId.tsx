import { createFileRoute } from "@tanstack/react-router";

import { useLeaveChanged } from "../../lib/browser/use-leave-changed";
import { requireSession } from "../../modules/auth/functions";
import { useFollowedAdd } from "../../modules/closet/components/add-save";
import { GarmentForm } from "../../modules/closet/components/GarmentForm";
import {
  DraftBack,
  RemoveDraft,
} from "../../modules/closet/drafts/components/DraftBack";
import { draftLink } from "../../modules/closet/client";
import {
  addDraftFn,
  closetNearbyFn,
  getDraftFn,
  removeDraftFn,
  removePhotoFn,
  updateItemFn,
  uploadPhotoFn,
} from "../../modules/closet/functions";
import { linkReadQuery } from "../../modules/enrichment/functions";
import { viewerUnitsQuery } from "../../modules/feed/functions";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import {
  bellStateFn,
  viewerZoneFn,
} from "../../modules/notifications/functions";
import { searchBrandsFn } from "../../modules/products/functions";
import { photoBlurStep } from "../../modules/safety/blur/components/PhotoBlur";

export const Route = createFileRoute("/closet/drafts/$draftId")({
  beforeLoad: ({ location }) => requireSession(location),
  loader: async ({ params }) => {
    const [draft, nearby, units, bell, zone] = await Promise.all([
      getDraftFn({ data: { draftId: params.draftId } }),
      closetNearbyFn(),
      viewerUnitsQuery(),
      bellStateFn(),
      viewerZoneFn(),
    ]);
    return { draft, nearby, units, bell, zone };
  },
  component: DraftPage,
});

function DraftPage() {
  const loaded = Route.useLoaderData();
  const { draft, bell } = loaded;
  const leaveChanged = useLeaveChanged();
  // The draft's id is its Add's key, so a second press after a lost
  // answer is answered with the first piece, as F's own Add is (#2280).
  const save = useFollowedAdd({
    add: async (garment) =>
      addDraftFn({ data: { draftId: draft.id, garment } }),
    change: (itemId, garment) => updateItemFn({ data: { itemId, garment } }),
  });
  return (
    <BelledLayout {...bell}>
      <GarmentForm
        heading="Add a piece"
        tempUnit={loaded.units.temp}
        back={<DraftBack />}
        afterSubmit={
          <RemoveDraft
            remove={() => removeDraftFn({ data: { draftId: draft.id } })}
            onRemoved={async () => {
              await leaveChanged({
                to: "/closet/drafts",
                state: { draftRemoved: true },
              });
            }}
          />
        }
        rail={{ nearby: loaded.nearby, reread: closetNearbyFn }}
        initial={{ productUrl: draft.url }}
        link={draftLink(draft, linkReadQuery, loaded.zone)}
        save={save}
        onSaved={async () => {
          await leaveChanged({ to: "/closet/drafts" });
        }}
        searchBrands={searchBrandsFn}
        submitLabel="Add to closet"
        pendingLabel="Adding"
        successMessage="Added to your closet."
        photo={{
          upload: uploadPhotoFn,
          remove: removePhotoFn,
          renderStep: photoBlurStep,
        }}
      />
    </BelledLayout>
  );
}
