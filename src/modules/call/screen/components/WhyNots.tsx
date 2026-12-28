import { useId, useState } from "react";
import type { JSX } from "react";

import { Mono, Spoken } from "../../../../ui";
import type { WhyNotRow } from "../facts";
import { moreWords, SCREEN_WORDS } from "../words";
import { ListCaption } from "./ListCaption";

/**
 * How many why-nots show before the fold (Round 62, 365: "up to three").
 */
const SHOWN_FIRST = 3;

/**
 * One why-not's answer, in TYPE.small. It is always in the page and hidden
 * while its question is closed, so the question's `aria-controls` never
 * points at nothing.
 */
function Answer({
  id,
  isOpen,
  text,
}: Readonly<{ id: string; isOpen: boolean; text: string }>): JSX.Element {
  return (
    <p id={id} hidden={!isOpen} className="m-0 pb-3 text-small text-quiet">
      {text}
    </p>
  );
}

/**
 * One why-not, a disclosure. The + and − are not said: the button's
 * `aria-expanded` gives the state.
 *
 * `onOpen` is told which row is open now, or none. A row told it `takesFocus`
 * takes the focus as it is drawn, then calls `onFocused`, so it is given the
 * focus once and never again.
 */
function WhyNotItem({
  row,
  takesFocus,
  onFocused,
  openId,
  onOpen,
}: Readonly<{
  row: WhyNotRow;
  takesFocus: boolean;
  onFocused: () => void;
  openId: string | undefined;
  onOpen: (pieceId: string | undefined) => void;
}>): JSX.Element {
  const isOpen = row.pieceId === openId;
  const answerId = useId();
  return (
    <li className="flex flex-col border-t border-hairline">
      <button
        type="button"
        ref={
          takesFocus
            ? (node) => {
                if (node === null) return;
                node.focus();
                onFocused();
              }
            : undefined
        }
        aria-expanded={isOpen}
        aria-controls={answerId}
        onClick={() => {
          onOpen(isOpen ? undefined : row.pieceId);
        }}
        className="target flex w-full cursor-pointer items-center justify-between gap-3 border-none bg-transparent p-0 text-left text-body font-semibold text-ink"
      >
        <span>{row.question}</span>
        <Mono step="md" className="font-normal">
          <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
        </Mono>
      </button>
      <Answer id={answerId} isOpen={isOpen} text={row.answer} />
    </li>
  );
}

/**
 * "N more": the why-nots past the third. Said with its subject, "2 more
 * why-nots", since "2 more" alone names no thing. Nothing when nothing is
 * folded. The press hands on the first row it reveals.
 */
function MoreRows({
  folded,
  onUnfold,
}: Readonly<{
  folded: readonly WhyNotRow[];
  onUnfold: (first: WhyNotRow) => void;
}>): JSX.Element | undefined {
  const [first] = folded;
  return first === undefined ? undefined : (
    <button
      type="button"
      onClick={() => {
        onUnfold(first);
      }}
      className="target mt-2 w-full cursor-pointer border-x-0 border-b-0 border-t border-hairline bg-transparent p-0 text-left text-small font-semibold text-ink underline underline-offset-4"
    >
      <Spoken {...moreWords(folded.length)} />
    </button>
  );
}

/**
 * B2's "Why not the X?": the reasoning for what the Call left out, one answer
 * open at a time.
 *
 * "N more" reveals the rest and goes; the reveal is one way. Focus moves to the
 * first row it revealed, so a keyboard is not left on a button that is gone.
 * Only that press moves focus: a row that comes in later takes none.
 */
export function WhyNots({
  rows,
}: Readonly<{ rows: readonly WhyNotRow[] }>): JSX.Element | undefined {
  const [openId, setOpenId] = useState<string>();
  const [isUnfolded, setIsUnfolded] = useState(false);
  const [focusId, setFocusId] = useState<string>();
  const shown = isUnfolded ? rows : rows.slice(0, SHOWN_FIRST);
  return rows.length === 0 ? undefined : (
    <section data-part="why-nots" className="flex flex-col">
      <ListCaption>{SCREEN_WORDS.whyNot}</ListCaption>
      {/* The gaps keep 8px between adjacent hit areas (Accessibility
          Contract, rule 03), though the board draws the rows flush. */}
      <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map((row) => (
          <WhyNotItem
            key={row.pieceId}
            row={row}
            takesFocus={row.pieceId === focusId}
            onFocused={() => {
              setFocusId(undefined);
            }}
            openId={openId}
            onOpen={setOpenId}
          />
        ))}
      </ul>
      <MoreRows
        folded={rows.slice(shown.length)}
        onUnfold={(first) => {
          setIsUnfolded(true);
          setFocusId(first.pieceId);
        }}
      />
    </section>
  );
}
