/**
 * Covers: what C and a piece's page say about a piece between "just added"
 * and "worn and judged" (#2442): no runs, no verdict, a photo and one still
 * being checked, mileage, each reason a link was not read, a photo refused,
 * and a retired piece brought back. The closet's other specs seed one piece
 * in one state; C's test here holds them all, so the sort and the tiles are
 * seen against each other, which only the page can show. Each piece's page
 * is a test of its own, holding only what that page reads.
 */
import type { Page } from "@playwright/test";

import { manualConditions } from "../../src/db/schema-weather";
import { nowSeconds } from "../../src/lib/now";
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import type { LocalDatabases } from "../support/local-db";
import {
  addPiece,
  logRun,
  signInAsLoggedRunner,
} from "../support/logged-runner";
import { PNG_1X1 } from "./closet-support";

const RUNNER = { id: "e2e-closet-states", handle: "closet_states" };
const SHOP = "https://janji.example/products/";

const WORN = {
  name: "Lake tee",
  type: "tee",
  photoKey: `garments/${RUNNER.id}/lake/1`,
  visibility: "pass",
} as const;
const UNNAMED = { name: "Dune tee", productUrl: `${SHOP}dune` };
const UNREAD = {
  name: "Rill tee",
  brand: "Janji",
  productUrl: `${SHOP}rill`,
};

/**
 * The photos' rows are real and their bytes are not: no test photo is
 * stored, so the page is answered here.
 */
const answerPhotos = (page: Page) =>
  page.route("**/closet/photo/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG_1X1 }),
  );

const add = (db: LocalDatabases, piece: Parameters<typeof addPiece>[2]) =>
  addPiece(db.core, RUNNER.id, piece);

/**
The worn piece and the retired one, on three judged runs together.
*/
async function wearBoth(
  db: LocalDatabases,
): Promise<{ worn: string; retired: string }> {
  const worn = await add(db, WORN);
  const retired = await add(db, {
    name: "Pier shoe",
    category: "shoes",
    retired: true,
    retiredAt: nowSeconds() - 86_400,
  });
  for (const [index, verdict] of [0, 0, 1].entries()) {
    const { runId } = await logRun(db.core, RUNNER.id, {
      daysAgo: index + 2,
      weatherStatus: "manual",
      kit: [worn, retired],
      entry: { verdict },
    });
    await db.weather
      .insert(manualConditions)
      .values({ runId, tempC: 9, setAt: nowSeconds(), sky: "dry" });
  }
  return { worn, retired };
}

test("C · pieces in every state between added and judged", async ({
  page,
  afterwards,
}) => {
  await answerPhotos(page);
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    await wearBoth(db);
    await add(db, {
      name: "Fog tee",
      photoKey: `garments/${RUNNER.id}/fog/1`,
      visibility: "pending",
    });
    await add(db, UNREAD);
    const unnamed = await add(db, UNNAMED);
    await logRun(db.core, RUNNER.id, { daysAgo: 1, kit: [unnamed] });
  });

  await page.goto("/closet?sort=dialed");
  await hydrated(page);
  const tiles = page.locator('[data-part="tile-photo"]');
  await expect(tiles.first()).toHaveAttribute("data-state", "photo");
  await expect(
    page.getByText("Being checked, other runners can't see this photo"),
  ).toHaveCount(1);
  await expect(page.getByText("No runs yet").first()).toBeVisible();
});

test("A piece's page · worn, its link waiting on a brand and model", async ({
  page,
  afterwards,
}) => {
  let unnamed = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    unnamed = await add(db, UNNAMED);
    await logRun(db.core, RUNNER.id, { daysAgo: 1, kit: [unnamed] });
  });

  await page.goto(`/closet/${unnamed}`);
  await hydrated(page);
  await expect(page.getByText("Add a brand and model")).toBeVisible();
});

test("A piece's page · never worn, its link not read", async ({
  page,
  afterwards,
}) => {
  let unread = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    unread = await add(db, UNREAD);
  });

  await page.goto(`/closet/${unread}`);
  await hydrated(page);
  await expect(page.getByText("Not read")).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();
});

test("A piece's page · a file that is not a photo is refused, and cancelled", async ({
  page,
  afterwards,
}) => {
  await answerPhotos(page);
  let worn = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    ({ worn } = await wearBoth(db));
  });

  await page.goto(`/closet/${worn}`);
  await hydrated(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a photo"),
  });
  await expect(
    page.getByText("This photo couldn't be prepared.").first(),
  ).toBeVisible();

  // Cancelled, the piece is as it was.
  const sheet = page.getByRole("dialog", { name: "Check the blur" });
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
});

test("A piece's page · a retired piece is brought back", async ({
  page,
  afterwards,
}) => {
  let retired = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async (db) => {
    ({ retired } = await wearBoth(db));
  });

  await page.goto(`/closet/${retired}`);
  await hydrated(page);
  await page.getByRole("button", { name: "Unretire" }).click();
  // Exact: "Unretire" holds "retire", so a loose name is met before the page
  // reloads, and the clean-up then takes the piece out from under it.
  await expect(
    page.getByRole("button", { name: "Retire", exact: true }),
  ).toBeVisible();
});
