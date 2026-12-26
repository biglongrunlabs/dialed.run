/**
 * A photo upload on the wire (design 393): the form its rows take, a
 * piece's and a kit's. The limits the app has to know before it sends one
 * are written on the part, each read from the constant the web reads, so
 * the committed contract changes when a limit does.
 *
 * The schema takes any file the API reads: its size is the form's ceiling,
 * which the reader holds first. The pipeline refuses a wrong one, with a
 * reason the app can tell apart, where a schema would only say "invalid".
 */
import { z } from "zod";

import {
  maxPhotoBytes,
  maxPhotoFormBytes,
  maxPhotosPerEntry,
} from "../../photo-constraints";
import { photoLongEdge } from "../../photo-pipeline";

/**
 * The form: one part, `photo`. `x-long-edge` is the longest edge, in
 * pixels, a photo is scaled down to before it is sent.
 */
function photoForm(limits: Readonly<Record<string, number>>) {
  return z.strictObject({
    photo: z
      .file()
      .max(maxPhotoFormBytes())
      .meta({
        maxLength: maxPhotoBytes(),
        "x-long-edge": photoLongEdge,
        ...limits,
      }),
  });
}

/**
`POST /v1/closet/pieces/{pieceId}/photo`'s form.
*/
export function piecePhotoFormSchema() {
  return photoForm({});
}

/**
`POST /v1/kits/{kitId}/photos`' form: `x-max-per-kit` is how many a kit holds.
*/
export function kitPhotoFormSchema() {
  return photoForm({ "x-max-per-kit": maxPhotosPerEntry });
}
