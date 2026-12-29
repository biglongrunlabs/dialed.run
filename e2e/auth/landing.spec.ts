/**
 * Covers: where a log-in lands (Au1; #2452): the feed and never home, with
 * home opened before it; `/` for a runner who logged in after seeing it
 * logged out; and one account per page load, through a log-out, Back and the
 * next log-in in one tab.
 *
 * Specs of their own rather than steps of the auth journey, because only the
 * real router, real log-ins and held answers together show any of it.
 */
import type { Page } from "@playwright/test";

import { accountEmail } from "../support/accounts";
import type { DemoAccount } from "../support/accounts";
import { expect, test } from "../support/a11y";

/**
Not a secret: every demo account's, from `support/runner.ts`.
*/
const PASSPHRASE = ["a", "long", "enough", "password"].join("-");

/**
How long each server answer is held, so a page drawn before it is seen.
*/
const HELD_MS = 300;

/**
 * What is looked for on every frame: words only home's logged-out face says,
 * and the start of two demo accounts' handles (`support/accounts.setup.ts`).
 */
const MARKS = {
  "logged-out home": "Have a code?",
  "feed's runner": "@feed_",
  "closet's runner": "@closet_",
};

/**
 * Holds every answer a page asks the server for from here on, and notes each
 * path it is at with the marks on it, once, across page loads. The answer
 * waits, not the request, as on a slow network.
 */
async function watchSlowly(page: Page): Promise<Set<string>> {
  const seen = new Set<string>();
  await page.exposeFunction("noteFrame", (frame: string) => {
    seen.add(frame);
  });
  await page.addInitScript((marks) => {
    const { document, location, requestAnimationFrame } = globalThis;
    let last = "";
    const look = () => {
      const text = document.querySelector("body")?.textContent ?? "";
      const found = Object.entries(marks)
        .filter(([, words]) => text.includes(words))
        .map(([mark]) => `, ${mark}`);
      const frame = `${location.pathname}${found.join("")}`;
      const note: unknown = Reflect.get(globalThis, "noteFrame");
      if (frame !== last && typeof note === "function") {
        last = frame;
        Reflect.apply(note, undefined, [frame]);
      }
      requestAnimationFrame(look);
    };
    look();
  }, MARKS);
  await page.route("**/_serverFn/**", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_MS);
    });
    await route.fulfill({ response });
  });
  return seen;
}

async function openHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
}

async function hydrated(page: Page): Promise<void> {
  await page
    .locator('html[data-hydrated="true"]')
    .waitFor({ state: "attached" });
}

async function logIn(page: Page, account: DemoAccount): Promise<void> {
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await page.getByLabel("Email").fill(accountEmail(account));
  await page.getByLabel("Password").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Log in" }).click();
}

async function onTheFeed(page: Page): Promise<void> {
  await expect(
    page.getByRole("heading", { level: 1, name: "Feed" }),
  ).toBeVisible();
  await hydrated(page);
}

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
  await expect(page).toHaveURL(/\/privacy$/u);
  const otherTab = await context.newPage();
  await openHydrated(otherTab, "/auth/login");
  await logIn(otherTab, "feed");
  await onTheFeed(otherTab);
  await otherTab.close();
  seen.clear();
  await page.goBack();
  await expect(
    page.getByRole("link", { name: "Go to your feed" }),
  ).toBeVisible();
  expect([...seen]).not.toContain("/, logged-out home");
});

test("a log-out, Back and the next log-in each open a page of their own", async ({
  page,
}) => {
  const seen = await watchSlowly(page);
  await openHydrated(
    page,
    "/auth/login?redirect=%2Fonboarding%2Fsettings%3Ffrom%3Dspec",
  );
  await logIn(page, "feed");
  const account = page.getByRole("link", { name: /^Account/u });
  await expect(account).toBeVisible();
  await hydrated(page);
  await account.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Account" }),
  ).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Log out on this device" }).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();

  seen.clear();
  await page.goForward();
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Faccount/u);
  await hydrated(page);
  await logIn(page, "closet");
  await expect(
    page.getByRole("heading", { level: 1, name: "Account" }),
  ).toBeVisible();
  expect([...seen].filter((frame) => frame.includes("feed's runner"))).toEqual(
    [],
  );
  expect([...seen]).toContain("/account/sign-in, closet's runner");
});
