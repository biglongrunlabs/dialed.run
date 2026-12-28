import { createFileRoute } from "@tanstack/react-router";

import { backToUpload } from "../../modules/runs/client";

/**
 * Retired: every import outcome renders on A1. The URL still resolves,
 * for a bookmark or an old tab, and lands there.
 */
export const Route = createFileRoute("/runs/import/$importId")({
  beforeLoad: backToUpload,
});
