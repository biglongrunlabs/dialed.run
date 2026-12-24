/**
 * The limits a photo is sent within, as Swift (PLAT-06, #1992; design 423),
 * read from the upload rows of `openapi/v1.json`. The generated client leaves
 * them out: the generator reads no `x-` field and no `maxLength`.
 */
import { readFileSync } from "node:fs";

import { z } from "zod";

export const PHOTO_LIMITS =
  "ios/Packages/DialedDomain/Sources/DialedDomain/Generated/PhotoLimits.swift";

const PIECE = "/v1/closet/pieces/{pieceId}/photo";
const KIT = "/v1/kits/{kitId}/photos";

const limit = z.number().int().positive();

function uploadSchema<Photo extends z.ZodType>(photo: Photo) {
  const schema = z.object({ properties: z.object({ photo }) });
  const form = z.object({ schema });
  const content = z.object({ "multipart/form-data": form });
  const requestBody = z.object({ content });
  return z.object({ post: z.object({ requestBody }) });
}

const sent = z.object({ maxLength: limit, "x-long-edge": limit });
const pieceUpload = uploadSchema(sent);
const kitUpload = uploadSchema(sent.extend({ "x-max-per-kit": limit }));
const paths = z.object({ [PIECE]: pieceUpload, [KIT]: kitUpload });
const document = z.object({ paths });

/**
 * The file's text. It stops when a piece and a kit take different photos,
 * since the app makes one photo for either.
 */
export function photoLimits(
  contract: unknown = JSON.parse(readFileSync("openapi/v1.json", "utf8")),
): string {
  const rows = document.parse(contract).paths;
  const piece = photoOf(rows[PIECE]);
  const kit = photoOf(rows[KIT]);
  if (
    piece.maxLength !== kit.maxLength ||
    piece["x-long-edge"] !== kit["x-long-edge"]
  )
    throw new Error("a piece's photo and a kit's have different limits");
  return `// Written by scripts/ios-golden-vectors.ts from openapi/v1.json.

/// The limits the server holds a photo to.
public enum PhotoLimits {
  /// The most bytes a photo may be sent as.
  public static let maxBytes = ${grouped(kit.maxLength)}
  /// The longest edge, in pixels, a photo is scaled down to before it is sent.
  public static let longEdge = ${String(kit["x-long-edge"])}
  /// How many photos a kit holds.
  public static let perKit = ${String(kit["x-max-per-kit"])}
}
`;
}

/**
 * As SwiftFormat groups a number of six digits or more: 10_485_760.
 */
function grouped(value: number): string {
  return value.toLocaleString("en-US").replaceAll(",", "_");
}

function photoOf<Photo>(row: {
  post: {
    requestBody: {
      content: {
        "multipart/form-data": { schema: { properties: { photo: Photo } } };
      };
    };
  };
}): Photo {
  return row.post.requestBody.content["multipart/form-data"].schema.properties
    .photo;
}
