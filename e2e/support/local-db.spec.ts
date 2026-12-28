import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { userProfiles } from "../../src/db/schema-core";
import { withLocalDb } from "./local-db";

/**
 * Guards the seeding contract itself: that `withLocalDb` reaches the same
 * local D1 the dev server serves from. If wrangler moves where local state
 * lives, every lane's fixtures would silently seed a database nobody reads —
 * the failure this test exists to make loud.
 *
 * Every write here is scoped to its own generated id. A bare
 * `delete(userProfiles)` would take the developer's local closet with it.
 */
const userId = `e2e-localdb-${String(Date.now())}`;

// A hook, not the test's own `finally`: a test that times out never reaches
// it (#2150).
test.afterEach(() =>
  withLocalDb(({ core }) =>
    core.delete(userProfiles).where(eq(userProfiles.userId, userId)),
  ),
);

test("withLocalDb round-trips a row through the dev server's D1", async () => {
  await withLocalDb(async ({ core }) => {
    await core
      .insert(userProfiles)
      .values({ userId, username: "local_db_probe" });
  });

  const found = await withLocalDb(async ({ core }) =>
    core.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
  );
  expect(found).toHaveLength(1);
  expect(found[0]?.username).toBe("local_db_probe");
});
