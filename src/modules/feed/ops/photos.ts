import { primaryCoreDb } from "../../../env";
import { purgePublicPagesFor } from "../../ops/public-web";
import { captureException } from "../../ops/sentry";
import { deleteEntryPhoto } from "../entries";

/**
 * One photo off a kit of the runner's, and their public pages told: the
 * one body the web's Delete photo and the app's both press.
 */
export async function deleteKitPhoto(
  userId: string,
  photoId: string,
): Promise<void> {
  await deleteEntryPhoto(
    primaryCoreDb(),
    userId,
    photoId,
    captureException,
    purgePublicPagesFor(userId),
  );
}
