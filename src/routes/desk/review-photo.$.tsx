import { createFileRoute } from "@tanstack/react-router";

import { optionalVerifiedUserId } from "../../modules/auth";
import { reviewerPhotoResponse } from "../../modules/feed/entries";

/**
 * The bytes of a photo Review shows: a kit's, a garment's or a quarantined
 * copy. Not `/feed/photo/$`, whose visibility rule refuses a hidden photo:
 * `reviewerPhotoResponse` requires an admin instead. That check is this
 * route's only gate, since `/desk`'s `beforeLoad` runs for pages alone.
 * The viewer is `optionalVerifiedUserId`, so an operator whose address is
 * unconfirmed is nobody here (D-113).
 */
export const Route = createFileRoute("/desk/review-photo/$")({
  server: {
    handlers: {
      GET: async ({ params }) =>
        reviewerPhotoResponse(
          params._splat ?? "",
          (await optionalVerifiedUserId()) ?? "",
        ),
    },
  },
});
