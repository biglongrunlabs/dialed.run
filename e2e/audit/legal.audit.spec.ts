/**
 * The styling audit's legal capture (design 205): the published policies,
 * signed out and signed in, and the terms prompt between them. Runs only
 * in the `audit-*` projects, while `AUDIT_SHOTS` is set.
 *
 * The texts are unpublished until the owner marks them (D-81), and an
 * unpublished one answers the not-found page. So a capture marks them in
 * its own worktree first, which the skill `styling-audit` says how to do
 * and undo. Without the mark these fail, rather than shoot "Nothing here".
 */
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";

import { termsAcceptances } from "../../src/db/schema-core";

import { expect, test } from "../support/a11y";
import { signInAsKnownUser } from "../support/known-user";
import { withLocalDb } from "../support/local-db";
import { see } from "./capture";
import { MAYA_HANDLE, MAYA_ID } from "./seed-db";

test.use({ a11yMode: "collect" });

const POLICIES = ["/privacy", "/terms", "/copyright"];

async function seePolicy(page: Page, path: string): Promise<void> {
  await see(page, path);
  await expect(
    page.locator("[data-part='system-state']"),
    `${path} is not published here: mark docs/legal first (skill styling-audit, "The legal pages")`,
  ).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeVisible();
}

test("legal pages, signed out", async ({ page }) => {
  for (const path of POLICIES) await seePolicy(page, path);
});

test("terms prompt and legal pages, signed in", async ({ page }) => {
  await signInAsKnownUser(page, MAYA_ID, MAYA_HANDLE);
  // Sign-up accepted the terms; without that the root's gate prompts.
  await withLocalDb(({ core }) =>
    core.delete(termsAcceptances).where(eq(termsAcceptances.userId, MAYA_ID)),
  );
  for (const path of ["/feed", "/account/terms"]) {
    await see(page, path);
    await expect(page.locator("h1").first()).toBeVisible();
  }
  for (const path of POLICIES) await seePolicy(page, path);
});
