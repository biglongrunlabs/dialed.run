/**
 * The server functions' input contracts, kept out of `functions.ts`: that
 * file imports `createServerFn`, whose virtual entries cannot load in the
 * vitest workers pool, so nothing in it can be tested or mutated there.
 */
import { z } from "zod";

import {
  correctionKeySchema,
  fileCorrectionSchema,
} from "../../lib/contracts/product-corrections";
import { ulidSchema } from "../../lib/ids";

/**
 * The brand autocomplete prefix, bounded because it comes from the client
 * and reaches the database, as an index range (`searchBrands`).
 */
export const brandSearchInput = z.object({ prefix: z.string().max(60) });

/**
 * WRONG?'s sheet (R48·129): the contract's own schema, which the sheet
 * runs first.
 */
export const fileCorrectionInput = fileCorrectionSchema();

/**
 * The product the sheet opens on: the read answers with what it says now
 * and the runner's own waiting values.
 */
export const correctionContextInput = z.object({ productId: ulidSchema });

/**
 * The Desk's decisions (R48·130), the contract's own schemas.
 */
export const correctionKeyInput = correctionKeySchema();
export { declineCorrectionSchema as declineCorrectionInput } from "../../lib/contracts/product-corrections";
