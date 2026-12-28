import { z } from "zod";

import { ControlRefusal, controlRefusalMessage } from "./control-refusal";
import { COUNT_MAX, LAST_SECOND } from "./sized";

/**
 * The revision of the fact a screen loaded, sent back with a press. A write
 * lands only `WHERE <revision> = <seen>` and bumps it, so a late duplicate of
 * an older press (a retry, a stale tab) writes nothing.
 *
 * A counter, not the value: after off → on → off, a switch's first press would
 * match its value again.
 */
export const seenRevisionSchema = z.number().int().nonnegative().lte(COUNT_MAX);

/**
 * A time the screen read, in epoch seconds, sent back with a press so the
 * write is held to it (designs 307 and 324): when a closure, a block or a
 * denial was made, as the page showed it. Enough where the page read the
 * time after it was written: then a late duplicate could match a newer
 * one only if the write, a page load, the press and the rewrite all fell
 * in one second. A value a press's own answer hands back (Undo's) is a
 * revision instead.
 */
export const seenTimeSchema = z.number().int().nonnegative().lte(LAST_SECOND);

/**
 * The cause line the control's failure band says.
 */
const CHANGED_SINCE_LOADED = "This changed since the page loaded.";

export function changedSinceLoaded(): ControlRefusal {
  return new ControlRefusal(CHANGED_SINCE_LOADED);
}

/**
 * A press, with the page read again if the server refused it: a refusal
 * of a press held to a revision means the screen is behind, and its next
 * press should hold what the page reads now.
 */
export async function whileFresh<T>(
  press: () => Promise<T>,
  onStale: (() => void) | undefined,
): Promise<T> {
  try {
    return await press();
  } catch (error) {
    if (controlRefusalMessage(error) !== undefined) onStale?.();
    throw error;
  }
}
