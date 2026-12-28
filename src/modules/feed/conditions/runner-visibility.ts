import { and } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { userProfiles } from "../../../db/schema-core";
import { runnerVisibleToViewer } from "../../safety/rules";

/**
 * The one read of `user_profiles` for runners a viewer may see, shared by
 * search and H: safety's `runnerVisibleToViewer` plus the caller's own
 * predicate. Each caller reads only some of the columns.
 */
export function runnersVisibleTo(
  database: DrizzleD1Database,
  viewerId: string,
  where: SQL | undefined,
) {
  return database
    .select({
      userId: userProfiles.userId,
      username: userProfiles.username,
      cityLabel: userProfiles.cityLabel,
    })
    .from(userProfiles)
    .where(and(where, runnerVisibleToViewer(viewerId)));
}
