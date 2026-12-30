import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { accountDeletions } from "../../../db/schema-core";

/**
 * No purge of this account has begun: from `purge_started_at` the purge
 * owns what is the runner's, so an export of theirs is neither readied nor
 * sent to be built again.
 */
export function purgeNotBegun(runner: SQLiteColumn | string): SQL {
  return sql`not exists (select 1 from ${accountDeletions} where ${accountDeletions.userId} = ${runner} and ${accountDeletions.purgeStartedAt} is not null)`;
}
