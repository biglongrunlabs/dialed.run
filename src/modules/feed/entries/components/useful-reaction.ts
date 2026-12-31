import { useState } from "react";

import { useControlAction } from "../../../../ui";
import type { UsefulOutcome } from "../reactions";

/**
 * Asks the server for the viewer's Useful as a state, and answers with the
 * state the server now holds — its own count and mark, never a ±1 on the
 * client's guess (law 8b) — or rejects with its refusal of an unconfirmed
 * runner.
 */
export type SetUsefulFn = (input: {
  data: { entryId: string; useful: boolean };
}) => Promise<UsefulOutcome>;

export interface UsefulReactionInput {
  entryId: string;
  usefulCount: number;
  viewerHasReacted: boolean;
  setUseful: SetUsefulFn;
}

/**
 * Useful's count and mark, shared by D's button and the E1 card.
 *
 * The press carries the state it wants, fixed when pressed, so Try again
 * repeats that same request: if the first one landed and only its answer was
 * lost, the retry changes nothing, where a toggle would take the mark back.
 *
 * Every press asks the server, whatever the page thinks of the runner's
 * address: a page's answer is as old as its loader, and a runner who confirmed
 * in another tab must not be told to confirm (D-113).
 */
export function useUsefulReaction({
  entryId,
  usefulCount,
  viewerHasReacted,
  setUseful,
}: UsefulReactionInput) {
  // What the server answered a press with, over what the page had read by
  // then. It stands until the page reads something else: a card kept from
  // before a press on the run's own page showed the old count for good,
  // since the fresh read never reached it (#2276).
  const [answer, setAnswer] = useState<{
    over: { count: number; reacted: boolean };
    now: { count: number; reacted: boolean };
  }>();
  const read = { count: usefulCount, reacted: viewerHasReacted };
  const isAnswerCurrent =
    answer?.over.count === read.count && answer.over.reacted === read.reacted;
  // Dropped, not only passed over: a later read that happens to match what
  // it answered over would bring it back.
  if (answer !== undefined && !isAnswerCurrent) setAnswer(undefined);
  const useful = isAnswerCurrent ? answer.now : read;
  const markUseful = useControlAction({
    action: async (isUseful: boolean) => {
      const result = await setUseful({ data: { entryId, useful: isUseful } });
      setAnswer({
        over: read,
        now: { count: result.count, reacted: result.useful },
      });
    },
    kicker: useful.reacted ? "Still marked" : "Not marked",
    confirmTrigger: "useful",
  });
  return { useful, markUseful };
}
