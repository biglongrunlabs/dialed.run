import type { entryPhotos } from "../../../db/schema-core";

/**
 * Screening has not answered for the photo yet: the classifier could not
 * be reached, and the retry cron asks it again. Nothing else counts. For
 * the author's own read only.
 */
export function isAwaitingScreening(
  status: (typeof entryPhotos.$inferSelect)["screenStatus"],
): boolean {
  return status === "pending";
}
