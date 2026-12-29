/**
 * Covers: DS2's rows and answers that `verdict-backlog.spec.ts` walks past
 * (#2442): a run with no conditions, a band the runner set, a kit with
 * nothing on it, each half of a row still missing, a save that fails and
 * the one that clears the queue. Only the page and its server together
 * show the last two: the queue is asked for again once it is clear.
 */
import { manualConditions } from "../../src/db/schema-weather";
import { nowSeconds } from "../../src/lib/now";
import { expect, test } from "../support/a11y";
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

test("DS2 · with nothing waiting, the page says so", async ({
  page,
  afterwards,
}) => {
  await signInAsLoggedRunner(page, afterwards, RUNNER);
  await page.goto("/runs/backlog");
  await hydrated(page);
  await expect(page.getByText("All logged")).toBeVisible();
});
