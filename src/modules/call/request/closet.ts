/**
 * The pieces the Call may choose: the runner's closet as it is now, read
 * through closet's door so each group and estimate is the one the closet shows.
 * `piecesOf` leaves retired pieces out, as the contract requires: a retired
 * piece is history, never a pick.
 */
import type { coreDb } from "../../../env";
import { piecesOf } from "../../closet/pieces";
import type { ClosetPiece } from "../contract";

type CoreDb = ReturnType<typeof coreDb>;

/**
 * The closet the request carries, and each piece's name as the closet grid
 * shows it. One read gives both.
 */
export interface ClosetAtHand {
  closet: ClosetPiece[];
  names: ReadonlyMap<string, string>;
}

export async function closetOf(
  db: CoreDb,
  runnerId: string,
): Promise<ClosetAtHand> {
  const pieces = await piecesOf(db, runnerId);
  return {
    closet: pieces.map((piece) => ({
      pieceId: piece.id,
      group: piece.group,
      estimate: piece.range,
    })),
    names: new Map(pieces.map((piece) => [piece.id, piece.label])),
  };
}
