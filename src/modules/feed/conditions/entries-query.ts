import type { SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SelectedFields } from "drizzle-orm/sqlite-core";

import { outfitEntries } from "../../../db/schema-core";

/**
 * The `select … from outfit_entries where …` shared by the profile's recent
 * entries (`profiles.ts`) and the consensus window (`consensus.ts`). Only this:
 * one is ordered and LIMITed, the other must be neither, so the two queries
 * stay separate.
 */
export function outfitEntriesSelect<TSelection extends SelectedFields>(
  database: DrizzleD1Database,
  columns: TSelection,
  where: SQL | undefined,
) {
  return database.select(columns).from(outfitEntries).where(where);
}
