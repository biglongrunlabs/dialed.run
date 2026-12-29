/**
 * Covers: what C and a piece's page say about a piece between "just added"
 * and "worn and judged" (#2442): no runs, no verdict, a photo and one still
 * being checked, mileage, each reason a link was not read, a photo refused,
 * and a retired piece brought back. The closet's other specs seed one piece
 * in one state; this is one closet holding them all, so the sort and the
 * tiles are seen against each other, which only the page can show.
 */
import { manualConditions } from "../../src/db/schema-weather";
import { nowSeconds } from "../../src/lib/now";
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import {
  addPiece,
  logRun,
  signInAsLoggedRunner,
} from "../support/logged-runner";
import { PNG_1X1 } from "./closet-support";

const RUNNER = { id: "e2e-closet-states", handle: "closet_states" };
const SHOP = "https://janji.example/products/";

test("C and a piece's page · every state between added and judged", async ({
  page,
  afterwards,
}) => {
  // The photos' rows are real and their bytes are not: no test photo is
  // stored, so the page is answered here.
  await page.route("**/closet/photo/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG_1X1 }),
  );
  const ids = { worn: "", retired: "", unnamed: "", unread: "" };
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    const add = (piece: Parameters<typeof addPiece>[2]) =>
      addPiece(db.core, RUNNER.id, piece);
    ids.worn = await add({
      name: "Lake tee",
      type: "tee",
      photoKey: `garments/${RUNNER.id}/lake/1`,
      visibility: "pass",
    });
    await add({
      name: "Fog tee",
      photoKey: `garments/${RUNNER.id}/fog/1`,
      visibility: "pending",
    });
    ids.unnamed = await add({ name: "Dune tee", productUrl: `${SHOP}dune` });
    ids.unread = await add({
      name: "Rill tee",
      brand: "Janji",
      productUrl: `${SHOP}rill`,
    });
    ids.retired = await add({
      name: "Pier shoe",
      category: "shoes",
      retired: true,
      retiredAt: nowSeconds() - 86_400,
    });
    for (const [index, verdict] of [0, 0, 1].entries()) {
      const { runId } = await logRun(db.core, RUNNER.id, {
        daysAgo: index + 2,
        weatherStatus: "manual",
        kit: [ids.worn, ids.retired],
        entry: { verdict },
      });
      await db.weather
        .insert(manualConditions)
        .values({ runId, tempC: 9, setAt: nowSeconds(), sky: "dry" });
    }
    await logRun(db.core, RUNNER.id, { daysAgo: 1, kit: [ids.unnamed] });
  });

  await page.goto("/closet?sort=dialed");
  await hydrated(page);
  const tiles = page.locator('[data-part="tile-photo"]');
  await expect(tiles.first()).toHaveAttribute("data-state", "photo");
  await expect(
    page.getByText("Being checked, other runners can't see this photo"),
  ).toHaveCount(1);
  await expect(page.getByText("No runs yet").first()).toBeVisible();

  await page.goto(`/closet/${ids.unnamed}`);
  await hydrated(page);
  await expect(page.getByText("Add a brand and model")).toBeVisible();

  await page.goto(`/closet/${ids.unread}`);
  await hydrated(page);
  await expect(page.getByText("Not read")).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();

  await page.goto(`/closet/${ids.worn}`);
  await hydrated(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a photo"),
  });
  await expect(
    page.getByText("This photo couldn't be prepared.").first(),
  ).toBeVisible();

  await page.goto(`/closet/${ids.retired}`);
  await hydrated(page);
  await page.getByRole("button", { name: "Unretire" }).click();
  // Exact: "Unretire" holds "retire", so a loose name is met before the page
  // reloads, and the clean-up then takes the piece out from under it.
  await expect(
    page.getByRole("button", { name: "Retire", exact: true }),
  ).toBeVisible();
});
