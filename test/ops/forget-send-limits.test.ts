import { beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/d1";

import { rateLimits } from "../../src/db/schema-core";
import { env } from "../../src/env";
import { forgetSendLimits } from "../../src/modules/ops/limits/rate-limit";
import { countRow, countedKeys } from "../rate-limit-rows";

const core = drizzle(env.DIALED_CORE);
const NOW = 1_760_000_000;

beforeEach(async () => {
  await core.delete(rateLimits);
});

/**
 * ACC-9: a purged account's address is not kept as the subject of a count.
 * A takedown receipt is counted by its inbox, not by the address as typed.
 */
describe("forgetSendLimits", () => {
  it("forgets a count kept under the address's inbox, and nobody else's", async () => {
    await core
      .insert(rateLimits)
      .values([
        countRow("verify", "first.last+runs@gmail.com", 1, NOW),
        countRow("takedown-to", "firstlast@gmail.com", 1, NOW),
        countRow("takedown-to", "someone@gmail.com", 1, NOW),
        countRow("verify", "firstlast@gmail.com", 1, NOW),
      ]);

    await forgetSendLimits(core, "First.Last+runs@gmail.com");

    const left = await countedKeys(core);
    expect(left.toSorted((a, b) => a.localeCompare(b))).toStrictEqual([
      "takedown-to:someone@gmail.com",
      // An account of its own, whose sends are its own.
      "verify:firstlast@gmail.com",
    ]);
  });
});
