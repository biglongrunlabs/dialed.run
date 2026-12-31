/**
 * Covers, beside `auth.journey.spec.ts` and `account.journey.spec.ts`,
 * which open live links: `/account/verify` for a link that has run out
 * (round 26 #11), signed out. A confirm link's Log in leads back to where
 * another is one press, and a change link's to Settings › Email, where the
 * change is asked for again (#2287).
 *
 * A link the app has no row for reads as one that ran out, so nothing is
 * seeded.
 */
import type { Page } from "@playwright/test";

import { newUlid } from "../../src/lib/ids";
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";

test.use({ storageState: { cookies: [], origins: [] } });

async function openRunOutLink(
  page: Page,
  purpose: "change" | "verify",
): Promise<void> {
  await page.goto(`/account/verify?token=${purpose}.${newUlid()}.run-out`);
  await hydrated(page);
  await expect(
    page.getByRole("heading", { name: "That link has expired" }),
  ).toBeVisible();
}

test("a confirm link that has run out leads to log-in, then to another", async ({
  page,
}) => {
  await openRunOutLink(page, "verify");
  await page.getByRole("link", { name: "Log in to resend" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/auth/login" &&
      url.searchParams.get("redirect") === "/account/check-email",
  );
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test("a change link that has run out leads to log-in, then to the change", async ({
  page,
}) => {
  await openRunOutLink(page, "change");
  await page.getByRole("link", { name: "Log in to resend" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/auth/login" &&
      url.searchParams.get("redirect") === "/account/email",
  );
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});
