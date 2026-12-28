/**
 * A runner's rotation, for their public profile when "Show my closet" is on
 * (D-151).
 *
 * **Only what the closet already says about a piece**: its name, its type,
 * and, for shoes alone, its mileage. Never how often it is worn (a routine),
 * which runs it was on, or a flag or a note. The caller decides whether the
 * rotation is shown at all.
 */
import { desc, eq } from "drizzle-orm";

import { wardrobeItems } from "../../db/schema-core";
import type { DistanceUnit } from "../../lib/contracts";
import { wholeDistanceForms } from "../../lib/contracts/measures";
import { garmentLabel } from "../../lib/garment-label";

import { computeUserPerformance } from "./service";
import { typeWordOf } from "./type-labels";

/**
 * One piece as the rotation lists it: its brand and model ("Nike Pegasus
 * 41"), and beside it its type ("Tights"), or when it is a pair of shoes
 * its mileage, "412 mi" drawn and "412 miles" said (#1581).
 */
export interface RotationPiece {
  readonly name: string;
  readonly detail: string | Readonly<{ shown: string; said: string }>;
}

/**
 * IN USE (everything not retired but shoes), SHOES (the pairs not
 * retired) and RETIRED (everything retired, shoes with their mileage),
 * newest first in each.
 */
export interface PublicRotation {
  readonly inUse: readonly RotationPiece[];
  readonly shoes: readonly RotationPiece[];
  readonly retired: readonly RotationPiece[];
}

type Piece = Pick<
  typeof wardrobeItems.$inferSelect,
  "id" | "name" | "brand" | "category" | "type" | "retired"
>;

/**
 * What the rotation reads of a piece: what it prints (brand and model,
 * type) and what sorts it (shoes, retired). Nothing else of the closet.
 */
const PIECE_COLUMNS = {
  id: wardrobeItems.id,
  name: wardrobeItems.name,
  brand: wardrobeItems.brand,
  category: wardrobeItems.category,
  type: wardrobeItems.type,
  retired: wardrobeItems.retired,
};

export async function publicRotation(
  database: Parameters<typeof computeUserPerformance>[0],
  userId: string,
  unit: DistanceUnit,
): Promise<PublicRotation> {
  const [pieces, performance] = await Promise.all([
    database
      .select(PIECE_COLUMNS)
      .from(wardrobeItems)
      .where(eq(wardrobeItems.userId, userId))
      .orderBy(desc(wardrobeItems.createdAt)),
    computeUserPerformance(database, userId),
  ]);
  const listed = (piece: Piece): RotationPiece => ({
    // Brand and model, as G's Most worn and the kit page name it
    // (R55·218d, R2-FEED-04); a piece with no brand by its name alone.
    name: garmentLabel({ ...piece, isGeneric: false }),
    detail: isShoes(piece)
      ? wholeDistanceForms(
          performance.get(piece.id)?.summary.mileageM ?? 0,
          unit,
        )
      : typeWordOf(piece.category, piece.type),
  });
  return {
    inUse: pieces
      .filter((piece) => !piece.retired && !isShoes(piece))
      .map((piece) => listed(piece)),
    shoes: pieces
      .filter((piece) => !piece.retired && isShoes(piece))
      .map((piece) => listed(piece)),
    retired: pieces
      .filter((piece) => piece.retired)
      .map((piece) => listed(piece)),
  };
}

function isShoes(piece: Piece): boolean {
  return piece.category === "shoes";
}
