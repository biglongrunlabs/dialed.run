/**
 * Server-fn glue (imported directly by route files, per modules/auth's
 * pattern) — keeps ./index.ts loadable in the vitest workers pool with no
 * TanStack virtual entries.
 */
import { createServerFn } from "@tanstack/react-start";

import { coreDb } from "../../env";
import { requireUserId, verifiedUserId } from "../auth";
import { requireAdmin } from "../safety/rules";
import {
  applyCorrection,
  correctionsQueue,
  declineCorrection,
} from "./correction-queue";
import { correctionContext, fileCorrection } from "./corrections";
import {
  brandSearchInput,
  correctionContextInput,
  correctionKeyInput,
  declineCorrectionInput,
  fileCorrectionInput,
} from "./inputs";
import { searchBrands } from "./service";

function db() {
  return coreDb();
}

export const searchBrandsFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => brandSearchInput.parse(data))
  .handler(async ({ data }) => {
    await requireUserId();
    const client = db();
    return searchBrands(client, data.prefix);
  });

// No server function here makes a product: `closet` makes one when a garment
// is saved (`withResolvedProduct`), and for an unconfirmed runner only once
// they confirm (D-113 Q1).

/**
 * WRONG?'s sheet (D-163, R48·129a): a correction reaches the Desk and, in
 * the end, every runner's garment, so it waits for a confirmed address.
 */
export const fileCorrectionFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => fileCorrectionInput.parse(data))
  .handler(async ({ data }) => {
    await fileCorrection(await verifiedUserId(), data);
  });

/**
 * What the sheet reads when it opens (R48·129): the product, what it says
 * now, and the runner's own waiting corrections. Their own and a shared
 * product's facts, so signed in is enough.
 */
export const correctionContextFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => correctionContextInput.parse(data))
  .handler(async ({ data }) =>
    correctionContext(await requireUserId(), data.productId),
  );

export const deskCorrectionsQuery = createServerFn({ method: "GET" }).handler(
  async () => {
    requireAdmin(await verifiedUserId());
    return correctionsQueue();
  },
);

/**
 * Apply. A name another product of the brand has is refused with an answer
 * the row can say, not an error.
 */
export const applyCorrectionFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => correctionKeyInput.parse(data))
  .handler(async ({ data }) => {
    const actorId = requireAdmin(await verifiedUserId());
    return applyCorrection({ actorId, key: data });
  });

export const declineCorrectionFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => declineCorrectionInput().parse(data))
  .handler(async ({ data }) => {
    const { reason, ...key } = data;
    const actorId = requireAdmin(await verifiedUserId());
    await declineCorrection({ actorId, key, reason });
  });
