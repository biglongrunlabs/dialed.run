/**
 * The daily sweep of access requests, run by `dispatch/scheduled.ts`. An answered
 * request is deleted 90 days after its answer; one nobody has answered stays. An
 * ask is deleted once its confirm link has run out, confirmed or not.
 */
import { and, inArray, lt } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { accessAsks, accessRequests } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import { nowSeconds } from "../../../lib/now";
import { ACCESS_CONFIRM_S } from "./access";

type Db = ReturnType<typeof drizzle>;

/**
How long an answered request is kept: 90 days (owner, approved with the sweep).
*/
const ANSWERED_KEPT_S = 90 * 24 * 60 * 60;

/**
 * The sweep's two deletes, for one batch. Exported so a test can read
 * which tables the sweep deletes from
 * (`test/account/purge-coverage.test.ts`).
 */
export function answeredRequestDeletes(db: Db, now: number) {
  const answeredLongAgo = and(
    inArray(accessRequests.status, ["invited", "declined"]),
    lt(accessRequests.updatedAt, now - ANSWERED_KEPT_S),
  );
  return [
    // batch-unguarded -- a sweep: with no request answered that long ago there
    // is nothing to delete, and the asks' delete reads nothing of this one
    db.delete(accessRequests).where(answeredLongAgo),
    // A confirmed ask has done its work, and an unconfirmed one can no
    // longer be confirmed: either way its link has run out. Reads through
    // `access_asks_created`.
    // batch-unguarded -- a sweep: with no ask past its confirm window there is
    // nothing to delete, and it reads nothing of the requests' delete
    db
      .delete(accessAsks)
      .where(lt(accessAsks.createdAt, now - ACCESS_CONFIRM_S)),
  ] as const;
}

/**
 * Delete requests answered more than 90 days ago.
 *
 * `updated_at` is the answer's time: inviting or declining is the last write a
 * request gets (`settleShown` in `invites.ts`), unless a declined address asks
 * again, which makes it pending and so no longer swept.
 *
 * An invited request's code stays: `invite_codes.request_id` keeps the id with no
 * foreign key, so a second press still finds the code, and D7 no longer shows
 * the address.
 *
 * Re-runnable (law 1): a second pass finds nothing past either cutoff.
 */
export async function forgetAnsweredRequests(
  db: Db = coreDb(),
  now = nowSeconds(),
): Promise<void> {
  await db.batch(answeredRequestDeletes(db, now));
}
