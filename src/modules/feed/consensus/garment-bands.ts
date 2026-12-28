/**
 * How many temperature bands a garment has a record in, which the delete
 * sheet names so a runner knows what the delete costs. A record is a
 * verdicted run the piece was worn on, in the 5 °C band of its judged feel.
 *
 * In feed, not closet: the band comes from the run's weather, which feed
 * reads, and feed imports closet, so the closet route composes this.
 *
 * Asked for when the sheet opens, never with the page: it walks every
 * verdicted run in the piece and then the weather.
 */
import { and, eq, isNotNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { z } from "zod";

import { outfitEntries, outfitEntryItems } from "../../../db/schema-core";
import { ulidSchema } from "../../../lib/ids";
import { bandFloorC } from "../../../lib/contracts/temperature";
import { captureException } from "../../ops/sentry";
import { observationsForEntries } from "../conditions";
import { judgedFeelsLikeC } from "../judged-conditions";

type Db = DrizzleD1Database;

export const garmentBandsInput = z.object({ itemId: ulidSchema });

/**
 * The number of distinct bands this runner's verdicted runs in this piece
 * fall in. Scoped to the runner in SQL: another runner's garment id is a
 * record of nothing.
 */
export async function garmentBandCount(
  db: Db,
  userId: string,
  itemId: string,
): Promise<number> {
  // Scoped by the entry's runner, with the kit row matched on both the entry
  // and the item.
  const worn = await db
    // fallow-ignore-next-line code-duplication -- fallow 3.34 matches drizzle's select/from/join/where grammar across tables; garmentBandCount reads one garment's verdicted runs for its band counts
    .select({ runId: outfitEntries.runId, verdict: outfitEntries.verdict })
    .from(outfitEntries)
    .innerJoin(
      outfitEntryItems,
      and(
        eq(outfitEntryItems.entryId, outfitEntries.id),
        eq(outfitEntryItems.itemId, itemId),
      ),
    )
    .where(
      and(eq(outfitEntries.userId, userId), isNotNull(outfitEntries.verdict)),
    );
  // The band cannot be read in SQL: it comes from an observation in
  // DIALED_WEATHER, and DIALED_CORE cannot join across databases
  // (CLAUDE.md §D1 query discipline). A run with no observation has no
  // band, and counts in none.
  const observations = await observationsForEntries(db, worn);
  const bands = new Set<number>();
  for (const entry of worn) {
    const observation = observations.get(entry.runId);
    if (observation !== undefined) {
      bands.add(bandFloorC(judgedFeelsLikeC(observation, entry.verdict)));
    }
  }
  return bands.size;
}

/**
 * The count, or `undefined` when it could not be had (law 5): the band row is
 * one line of what a delete costs, and a weather lookup that fails must
 * not take the sheet — let alone the delete — down with it. The failure
 * goes to Sentry with the garment and runner, and the sheet leaves the
 * row out.
 */
export async function garmentBandCountOrNone(
  db: Db,
  userId: string,
  itemId: string,
  count: typeof garmentBandCount = garmentBandCount,
  report: typeof captureException = captureException,
): Promise<number | undefined> {
  try {
    return await count(db, userId, itemId);
  } catch (error) {
    report(error, { surface: "garment-band-count", userId, itemId });
    return undefined;
  }
}
