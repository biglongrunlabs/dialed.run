import { expect, test } from "@playwright/test";
import { eq, sql } from "drizzle-orm";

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

test("a value of each kind comes back from the server's D1 as it was bound", async () => {
  const none: unknown = JSON.parse("null");
  const text = 'it\'s a ? and a "quote"';
  const rows = await withLocalDb(({ core }) =>
    core.values(
      sql`select ${text}, ${7}, ${-1.5}, ${none}, typeof(${7}), ${7} / ${2}`,
    ),
  );
  expect(rows).toEqual([[text, 7, -1.5, none, "real", 3.5]]);
});

test("a batch is one transaction, and a refusal says why", async () => {
  const row = { userId, username: "local_db_batch" };
  const twice = withLocalDb(({ core }) =>
    core.batch([
      core.insert(userProfiles).values(row),
      core.insert(userProfiles).values(row),
    ]),
  );
  await expect(twice).rejects.toThrow("UNIQUE constraint failed");
  const left = await withLocalDb(({ core }) =>
    core.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
  );
  expect(left).toEqual([]);
});
