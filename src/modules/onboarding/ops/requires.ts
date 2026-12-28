import type { DrizzleD1Database } from "drizzle-orm/d1";

import { hasOnboarded } from "../profile";

/**
 * Whether this visitor should be sent into onboarding.
 *
 * A signed-out visitor never is: O1 needs a session. Asked on every visit, not
 * once at signup (R-52): every step past O1 is skippable, so a runner who bails
 * must be able to come back to it.
 */
export async function requiresOnboarding(
  db: DrizzleD1Database,
  userId: string | undefined,
): Promise<boolean> {
  return userId !== undefined && !(await hasOnboarded(db, userId));
}
