/**
 * Covers: logging in and out load the page afresh, and the session is
 * checked before a page is drawn (#2452): Back after a log-out, the closet's
 * address after one, a second runner's log-in in the same tab, a session
 * ended on the server, and a log-out that fails.
 *
 * Specs of their own rather than steps of the auth journey, because only the
 * real router, two real log-ins and held answers together show any of it.
 * `account-change.webkit.spec.ts` has the first in WebKit.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import {
  FIRST,
  SECOND,
  backAfterLogOut,
  endSession,
  framesOf,
  logIn,
  logOutButton,
  onTheCloset,
  onTheFeed,
  openClosetThenSettings,
  openHydrated,
  removePieces,
  seedPieces,
  watchSlowly,
} from "./account-change";

// Two log-ins and a dozen held answers a test.
test.describe.configure({ timeout: 60_000 });

test.beforeAll(seedPieces);
test.afterAll(removePieces);

/**
The second runner, logged in, is shown their own closet and account.
*/
async function secondRunnerLooksRound(page: Page): Promise<void> {
  await onTheCloset(page, SECOND.piece);
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("link", { name: /^Account/u }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Account" }),
  ).toBeVisible();
  await expect(page.getByText(SECOND.handle)).toBeVisible();
}

test("after a log-out, Back and the closet's address ask for a log-in", async ({
  page,
}) => {
  await backAfterLogOut(page);
});

test("after a log-out, the next runner's closet and account are their own from the first frame", async ({
  page,
}) => {
  const seen = await watchSlowly(page);
  await openClosetThenSettings(page);
  await logOutButton(page).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  seen.clear();
  await page.getByRole("link", { name: "Log in" }).click();
  await logIn(page, SECOND.account);
  await onTheFeed(page);
  await page.getByRole("link", { name: "Closet", exact: true }).click();
  await secondRunnerLooksRound(page);
  expect(framesOf(seen, "first runner")).toEqual([]);
});

test("once the session has ended, a page opened before asks for a log-in, and the next runner sees their own", async ({
  page,
}) => {
  const seen = await watchSlowly(page);
  await openClosetThenSettings(page);
  await endSession(page);
  seen.clear();
  await page.getByRole("link", { name: "Closet", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Fcloset/u);
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  // The page being left stays until the server answers; the closet kept from
  // before is not drawn in its place.
  expect(framesOf(seen, "first runner").join(" ")).not.toContain("piece");
  seen.clear();
  await logIn(page, SECOND.account);
  await secondRunnerLooksRound(page);
  expect(framesOf(seen, "first runner")).toEqual([]);
});

test("a log-out that fails stays on the page and says so", async ({ page }) => {
  await openHydrated(page, "/auth/login?redirect=%2Fonboarding%2Fsettings");
  await logIn(page, FIRST.account);
  await expect(logOutButton(page)).toBeVisible();
  await hydrated(page);
  await page.route("**/api/auth/sign-out", (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await logOutButton(page).click();
  await expect(page.getByText("Still logged in")).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\/settings$/u);
  await page.reload();
  await expect(logOutButton(page)).toBeVisible();
});
