/**
 * Covers: A2 over a closet the filter does not fit (#2442): a photo tile, a
 * category's chip holding a pick, a picked piece in its "outside" row, the
 * filter off, and a run with no conditions, which has no filter at all.
 * `a2-attach.conformance.spec.ts` measures the page; this presses it, and
 * the outside row is made of the server's match and the press together.
 */
import { manualConditions } from "../../src/db/schema-weather";
import { nowSeconds } from "../../src/lib/now";
import { PNG_1X1 } from "../closet/closet-support";
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import {
  addPiece,
  logRun,
  signInAsLoggedRunner,
} from "../support/logged-runner";

const RUNNER = { id: "e2e-picker-states", handle: "picker_states" };

test("A2 · a pick outside the conditions, a chip's pick, and no conditions", async ({
  page,
  afterwards,
}) => {
  await page.route("**/closet/photo/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG_1X1 }),
  );
  const runs = { cold: "", bare: "" };
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    await addPiece(db.core, RUNNER.id, {
      name: "Lake tee",
      photoKey: `garments/${RUNNER.id}/lake/1`,
      visibility: "pass",
    });
    await addPiece(db.core, RUNNER.id, {
      name: "Heat singlet",
      type: "singlet",
      estTempLowC: 22,
      estTempHighC: 32,
    });
    await addPiece(db.core, RUNNER.id, {
      name: "Fog cap",
      category: "headwear",
    });
    const cold = await logRun(db.core, RUNNER.id, {
      daysAgo: 2,
      weatherStatus: "manual",
    });
    runs.cold = cold.runId;
    await db.weather.insert(manualConditions).values({
      runId: cold.runId,
      tempC: 4,
      setAt: nowSeconds(),
      sky: "dry",
    });
    const bare = await logRun(db.core, RUNNER.id, { daysAgo: 1 });
    runs.bare = bare.runId;
  });

  await page.goto(`/feed/attach/${runs.cold}`);
  await hydrated(page);
  const picker = page.locator('[data-slot="closet-picker"]');
  const filter = picker.getByRole("button", { name: /matches conditions/u });
  const singlet = picker.getByRole("button", { name: "Heat singlet" });
  await expect(singlet).toHaveCount(0);
  await filter.click();
  await singlet.click();
  await filter.click();
  await expect(picker.locator('[data-part="outside-row"]')).toBeVisible();

  await page.goto(`/feed/attach/${runs.bare}`);
  await hydrated(page);
  await expect(singlet).toBeVisible();
  await expect(filter).toHaveCount(0);
});
