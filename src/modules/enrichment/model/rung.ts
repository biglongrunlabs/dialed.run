import type { ExtractedProduct } from "../../../lib/contracts";
import type { ModelTurn } from "./counted";
import { fillBlanksFrom } from "../extracted";
import { pageTextFor } from "./page-text";

/**
 * The model rung: the one source of composition, filling whatever the
 * declared rungs left blank. It runs on every page when a model is
 * configured, since no declared rung supplies a composition; a page that
 * names another product costs no call (#2289).
 *
 * It never overwrites: `fillBlanksFrom` is the ladder's own rule, so a name
 * or an image the shop declared stays.
 */

export interface ModelPass {
  extracted: ExtractedProduct;
  /**
  Whether the model actually contributed a field nothing else had.
  */
  didContribute: boolean;
}

/**
 * Ask the model and fill what it found into the blanks.
 *
 * **Nothing is caught here, on purpose.** The model is the only source of
 * composition, so a swallowed error would write a product with none and
 * mark it `done`, which `requestEnrichment` never claims again. The
 * consumer decides instead: no readable answer fails the try, anything else
 * is the queue's to retry (`isTerminalFailure`).
 */
export async function modelPass(
  turn: ModelTurn,
  extracted: ExtractedProduct,
  page: { html: string; url: string },
): Promise<ModelPass> {
  const found = await turn.model.extract(turn.receipt, pageTextFor(page.html), {
    url: page.url,
  });
  return { extracted, didContribute: fillBlanksFrom(extracted, found) > 0 };
}
