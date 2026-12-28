import { createFileRoute } from "@tanstack/react-router";

import { coreDb } from "../../env";
import { sessionFromRequest } from "../../modules/auth";
import { itemPhotoResponse } from "../../modules/closet/ops";

/**
 * The runner's own garment photo. "No such item" and "not yours" are the
 * same 404, so a piece's existence never leaks.
 */
export const Route = createFileRoute("/closet/photo/$itemId/$size")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const session = await sessionFromRequest(request);
        if (!session) return new Response("Unauthorized", { status: 401 });
        const served = await itemPhotoResponse(
          coreDb(),
          session.user.id,
          params.itemId,
          params.size,
          request.headers.get("if-none-match"),
          new URL(request.url).searchParams.get("v"),
        );
        return served ?? new Response("Not found", { status: 404 });
      },
    },
  },
});
