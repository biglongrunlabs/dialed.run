/**
 * Covers: #2546, what the next page shows after a delete or a saved edit.
 * Only a browser and its server together show it: the router draws a page
 * it kept while it reads that page again. So every read is held here, and
 * the page is looked at the moment it is drawn. And #2554: a deleted piece's
 * page, reached inside the app, says the piece is gone.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import {
  addPiece,
  logRun,
  signInAsLoggedRunner,
} from "../support/logged-runner";

const RUNNER = { id: "e2e-fresh-after-change", handle: "fresh_after_change" };
const HELD_MS = 1000;

/**
 * Holds the answer of every read, which is what a page kept from before the
 * change shows in place of.
 */
async function holdReads(page: Page): Promise<void> {
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_MS);
    });
    await route.fulfill({ response });
  });
}

/**
Opens a link of this page's, in place, so the router keeps the page left.
*/
async function follow(page: Page, href: string): Promise<void> {
  await page.locator(`a[href="${href}"]:visible`).first().click();
  await expect(page).toHaveURL(href);
}

test("a deleted piece is off the closet as soon as it shows, and gone from Back", async ({
  page,
  afterwards,
}) => {
  let piece = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async ({ core }) => {
    piece = `/closet/${await addPiece(core, RUNNER.id, { name: "Old tee" })}`;
    await addPiece(core, RUNNER.id, { name: "Kept tee" });
  });
  await page.goto("/closet");
  await hydrated(page);
  await follow(page, piece);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await holdReads(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete" })
    .click();

  await expect(page.getByRole("heading", { name: /^Closet/u })).toBeVisible();
  expect(await page.locator(`a[href="${piece}"]`).count()).toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(piece);
  await expect(page.getByRole("heading", { name: /^Closet/u })).toBeHidden();
  expect(await page.getByRole("heading", { name: "Old tee" }).count()).toBe(0);
  await expect(
    page.getByText("That piece isn't in your closet."),
  ).toBeVisible();
});

test("a saved piece shows its new name at once, and Edit opens on it", async ({
  page,
  afterwards,
}) => {
  let id = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async ({ core }) => {
    id = await addPiece(core, RUNNER.id, { name: "Old tee" });
  });
  await page.goto(`/closet/${id}`);
  await hydrated(page);
  await follow(page, `/closet/edit/${id}`);
  const name = page.getByLabel(/^(?:Name|Model)/u).first();
  await name.fill("New tee");
  await holdReads(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect(page).toHaveURL(`/closet/${id}`);
  await expect(
    page.getByRole("link", { name: "Edit", exact: true }),
  ).toBeVisible();
  expect(await page.getByRole("heading", { name: "Old tee" }).count()).toBe(0);

  await follow(page, `/closet/edit/${id}`);
  await expect(name).toHaveValue("New tee");
});

test("a deleted run is off Runs as soon as it shows", async ({
  page,
  afterwards,
}) => {
  let run = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async ({ core }) => {
    const { runId } = await logRun(core, RUNNER.id, { daysAgo: 2 });
    run = `/runs/${runId}`;
    await logRun(core, RUNNER.id, { daysAgo: 4 });
  });
  await page.goto("/runs");
  await hydrated(page);
  await follow(page, run);
  await page.getByRole("button", { name: "Delete this run" }).click();
  await holdReads(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();

  await expect(
    page.getByRole("heading", { name: "Runs", exact: true }),
  ).toBeVisible();
  expect(await page.locator(`a[href="${run}"]`).count()).toBe(0);
});

test("a deleted kit is off the runner's profile as soon as it shows", async ({
  page,
  afterwards,
}) => {
  let kit = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async ({ core }) => {
    const tee = await addPiece(core, RUNNER.id, { name: "Old tee" });
    const { entryId } = await logRun(core, RUNNER.id, {
      daysAgo: 2,
      kit: [tee],
    });
    kit = `/feed/entry/${entryId}`;
  });
  await page.goto("/feed/me");
  await hydrated(page);
  await follow(page, kit);
  await page.getByRole("button", { name: "Delete this kit" }).click();
  await holdReads(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete kit" })
    .click();
  await expect(page.getByText("Kit deleted.").first()).toBeVisible();

  await follow(page, "/feed/me");
  await expect(
    page.getByRole("heading", { name: /fresh_after_change/u }),
  ).toBeVisible();
  expect(await page.locator(`a[href="${kit}"]`).count()).toBe(0);
});
