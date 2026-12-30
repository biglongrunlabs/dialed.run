import { sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { nowSeconds } from "../src/lib/now";
import {
  emailLinkWrite,
  type LinkPurpose,
} from "../src/modules/account/verification/email-links";

/**
 * A link this runner already holds, for a test that starts from one: written
 * whatever state the account is in, and its token.
 */
export async function issueEmailLink(
  db: ReturnType<typeof drizzle>,
  link: Readonly<{ userId: string; purpose: LinkPurpose; email: string }>,
  now = nowSeconds(),
): Promise<string> {
  const { token, write } = await emailLinkWrite(
    db,
    { ...link, heldTo: sql`1` },
    now,
  );
  await write;
  return token;
}
