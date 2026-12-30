/**
 * Covers: DS2's rows and answers that `verdict-backlog.spec.ts` walks past
 * (#2442): a run with no conditions, a band the runner set, a kit with
 * nothing on it, each half of a row still missing, a save that fails and
 * the one that clears the queue. Only the page and its server together
 * show the last two: the queue is asked for again once it is clear.
 */
import type { Page } from "@playwright/test";

import { manualConditions } from "../../src/db/schema-weather";
import { nowSeconds } from "../../src/lib/now";
import { expect, test, type Afterwards } from "../support/a11y";
import { hydrated } from "../support/demo";
import { logRun, signInAsLoggedRunner } from "../support/logged-runner";
import { isServerFnCall } from "../support/server-fn";

const RUNNER = { id: "e2e-backlog-states", handle: "backlog_states" };

test("DS2 · what a row still needs, a save that fails, and a queue cleared", async ({
  page,
  afterwards,
}) => {
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    const { runId } = await logRun(db.core, RUNNER.id, {
      daysAgo: 3,
      weatherStatus: "manual",
      kit: [],
    });
    await db.weather
      .insert(manualConditions)
      .values({ runId, tempC: 7, setAt: nowSeconds(), sky: "dry" });
    await logRun(db.core, RUNNER.id, { daysAgo: 2 });
  });
  await page.goto("/runs/backlog");
  await hydrated(page);

  const rows = page.getByRole("row");
  const withKit = rows.filter({ hasText: "No kit on this run" });
  const without = rows.filter({ hasText: "No usual kit here" });
  await expect(withKit).toContainText("Set");
  await expect(without).toContainText("No conditions");

  await withKit.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Choose how it felt, 1 to 5." }),
  ).toHaveCount(1);
  await withKit.press("ArrowDown");
  await expect(without).toBeFocused();
  await without.press("Enter");
  await expect(without).toContainText("Pick");

  let isFailing = true;
  await page.route("**/_serverFn/**", (route) =>
    isFailing && isServerFnCall(route.request().url(), "judgeBacklogKit")
      ? route.abort()
      : route.fallback(),
  );
  await without.press("ArrowUp");
  await withKit.press("3");
  await withKit.press("Enter");
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  isFailing = false;
  await again.click();
  await expect(page.getByText(/1 of 2 saved/u)).toBeVisible();

  // Read again, the queue holds only the run still to do.
  await page.reload();
  await hydrated(page);
  await expect(without).toBeVisible();
  await expect(withKit).toHaveCount(0);
});

/**
 * Signs in to the queue with `daysAgo`'s runs in it, each with a kit, fails
 * the first run's save from the keyboard, and presses Try again there too.
 */
async function retryFirstRow(
  page: Page,
  afterwards: Afterwards,
  daysAgo: readonly number[],
): Promise<void> {
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    for (const each of daysAgo) {
      await logRun(db.core, RUNNER.id, { daysAgo: each, kit: [] });
    }
  });
  await page.goto("/runs/backlog");
  await hydrated(page);
  let isFailing = true;
  await page.route("**/_serverFn/**", (route) =>
    isFailing && isServerFnCall(route.request().url(), "judgeBacklogKit")
      ? route.abort()
      : route.fallback(),
  );
  const row = page.getByRole("row").nth(1);
  await row.press("3");
  await row.press("Enter");
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  isFailing = false;
  await again.press("Enter");
}

test("DS2 · Try again saves its row, and focus goes to the next (#2460)", async ({
  page,
  afterwards,
}) => {
  await retryFirstRow(page, afterwards, [3, 2]);
  await expect(page.getByText(/1 of 2 saved/u)).toBeVisible();
  const next = page.getByRole("row").nth(2);
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-current", "true");
  // The keys go on from there. It also leaves the first row in the tab
  // order, for the Tab walk at the end: Tab through an earlier row's
  // buttons selects that row, so the walk meets only the first.
  await next.press("ArrowUp");
  await expect(page.getByRole("row").nth(1)).toBeFocused();
});

test("DS2 · Try again saves the last row, and focus goes to what the page says next (#2460)", async ({
  page,
  afterwards,
}) => {
  await retryFirstRow(page, afterwards, [2]);
  const line = page.getByText(/^Every run has a verdict\./u);
  await expect(line).toBeFocused();
  // Clearing the queue reads the page again, and the bell's count goes once
  // it has: focus stays on the line through that, and the page is at rest
  // for its transcript.
  await expect(
    page.getByRole("link", { name: "Notifications", exact: true }),
  ).toBeVisible();
  await expect(line).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Go to your runs" }),
  ).toBeFocused();
});

test("DS2 · with nothing waiting, the page says so", async ({
  page,
  afterwards,
}) => {
  await signInAsLoggedRunner(page, afterwards, RUNNER);
  await page.goto("/runs/backlog");
  await hydrated(page);
  await expect(page.getByText("All logged")).toBeVisible();
});
