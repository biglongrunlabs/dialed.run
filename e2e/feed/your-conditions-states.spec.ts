/**
 * Covers: Feed's Your conditions tab for a runner with a saved place whose
 * weather does not load, then loads with nothing (#2442). The answer is
 * dropped and then given here, so the test waits on no weather service.
 */
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import { signInAsLoggedRunner } from "../support/logged-runner";
import { isServerFnCall } from "../support/server-fn";

const RUNNER = {
  id: "e2e-conditions-states",
  handle: "conditions_states",
  profile: { cityLabel: "Duluth, MN, United States", lat: 46.79, lng: -92.1 },
};

test("E2-lite · a saved place whose weather fails, then has none", async ({
  page,
  afterwards,
}) => {
  let isDropped = true;
  await page.route("**/_serverFn/**", async (route) => {
    if (!isServerFnCall(route.request().url(), "yourConditionsQuery")) {
      await route.fallback();
    } else if (isDropped) {
      await route.abort();
    } else {
      // No reading for the place: what the server answers with nothing.
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ context: {} }),
      });
    }
  });
  await signInAsLoggedRunner(page, afterwards, RUNNER);

  await page.goto("/feed");
  await hydrated(page);
  await expect(page.getByText("Weather for Duluth, MN")).toBeVisible();
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();

  isDropped = false;
  await again.click();
  await expect(
    page.getByRole("heading", { name: "No weather yet" }),
  ).toBeVisible();
});
