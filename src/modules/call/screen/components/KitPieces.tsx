import type { JSX } from "react";

import { Mono } from "../../../../ui";
import type { B2Piece } from "../../evidence";
import { DrawnLine } from "./DrawnLine";

/**
 * The kit, one row a piece, as a list so a screen reader says how many pieces
 * it has. A piece the lookup has no name for draws its line alone: the screen
 * writes no name of its own. With no piece there is no list, since an empty one
 * would be announced.
 */
export function KitPieces({
  pieces,
}: Readonly<{ pieces: readonly B2Piece[] }>): JSX.Element | undefined {
  return pieces.length === 0 ? undefined : (
    <ul role="list" data-part="kit" className="m-0 flex list-none flex-col p-0">
      {pieces.map((piece) => (
        <li
          key={piece.pieceId}
          className="flex flex-col gap-1 border-t border-hairline py-3"
        >
          <PieceName name={piece.name} />
          <Mono step="xs" className="text-quiet">
            <DrawnLine line={piece.line} />
          </Mono>
        </li>
      ))}
    </ul>
  );
}

function PieceName({
  name,
}: Readonly<{ name: string | undefined }>): JSX.Element | undefined {
  return name === undefined ? undefined : (
    <span className="font-display text-heading">{name}</span>
  );
}

/**
 * B2's hi-viz field. With no sentence it is absent, not empty. The paragraph
 * holds no measure, so it needs no said form. Its text is accent ink, which
 * stays ink on a dark page.
 */
export function KitParagraph({
  text,
}: Readonly<{ text: string | undefined }>): JSX.Element | undefined {
  if (text === undefined) return undefined;
  return (
    <p
      data-part="paragraph"
      className="m-0 bg-hi-viz p-4 text-body text-accent-ink"
    >
      {text}
    </p>
  );
}
