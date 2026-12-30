/**
 * Covers: where a log-in lands (Au1; #2452): the feed and never home, with
 * home opened before it; and `/` for a runner who logged in after seeing it
 * logged out.
 *
 * Specs of their own rather than steps of the auth journey, because only the
 * real router, real log-ins and held answers together show any of it.
 */
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import { logIn, onTheFeed, openHydrated, watchSlowly } from "./account-change";

test("a log-in lands on the feed, and home is never drawn on the way", async ({
  page,
}) => {
  const seen = await watchSlowly(page);
  await openHydrated(page, "/");
  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  seen.clear();
  await logIn(page, "feed");
  await onTheFeed(page);
  expect([...seen].filter((frame) => frame !== "/auth/login")).toEqual([
    "/feed",
  ]);
});

test("home, opened again after a log-in in another tab, shows its logged-in face alone", async ({
  page,
  context,
}) => {
  const seen = await watchSlowly(page);
  await openHydrated(page, "/");
  await page.getByRole("link", { name: "Privacy" }).first().click();
  // Left where it clicked, the pointer rests on a link of the next page, which
  // preloads that page again (#2500).
  await page.mouse.move(0, 0);
  await expect(page).toHaveURL(/\/privacy$/u);
  // The address moves before the page has loaded, and home stays drawn until
  // it has. A request still to go out would carry the log-in below.
  await expect(
    page.getByRole("heading", { name: /^Every run has an outfit/u }),
  ).toBeHidden();
  const loadedAgain = page.waitForEvent("load");
  const otherTab = await context.newPage();
  await openHydrated(otherTab, "/auth/login");
  await logIn(otherTab, "feed");
  // This tab hears of the log-in, and loads its page again. Waited for
  // first: every assertion, the other tab's too, has this page checked.
  await loadedAgain;
  await hydrated(page);
  await onTheFeed(otherTab);
  await otherTab.close();
  seen.clear();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: /^Every run has an outfit/u }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Go to your feed" }),
  ).toBeVisible();
  expect([...seen]).not.toContain("/, logged-out home");
});
