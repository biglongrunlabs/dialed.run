/**
 * Covers: the open web's two pages holding what their journey's one kit
 * does not (#2442): more kits than the page lists, an indoor run, four
 * stats, a piece with no link, a rotation with shoes and a retired piece,
 * and a handle long enough to step down. The pages are drawn by the server
 * for a stranger, so only a request with no session shows them.
 */
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import {
  addPiece,
  logRun,
  signInAsLoggedRunner,
} from "../support/logged-runner";

const RUNNER = {
  id: "e2e-public-states",
  handle: "open_web_states_runs",
  profile: { publicProfile: true, publicCloset: true },
};

test("/@handle and /kit · a stranger reads a full profile and an indoor kit", async ({
  page,
  afterwards,
}) => {
  let indoor = "";
  await signInAsLoggedRunner(page, afterwards, RUNNER, async ({ core }) => {
    const tee = await addPiece(core, RUNNER.id, { name: "Lake tee" });
    const shoe = await addPiece(core, RUNNER.id, {
      name: "Pier shoe",
      category: "shoes",
    });
    await addPiece(core, RUNNER.id, { name: "Old cap", retired: true });
    const entry = { audience: "world", verdict: 0 } as const;
    for (const daysAgo of [5, 4, 3]) {
      await logRun(core, RUNNER.id, { daysAgo, kit: [tee, shoe], entry });
    }
    ({ entryId: indoor } = await logRun(core, RUNNER.id, {
      daysAgo: 2,
      kit: [tee],
      entry,
      indoor: true,
      movingS: 2640,
      elevationGainM: 42,
    }));
  });
  await page.context().clearCookies();

  await page.goto(`/@${RUNNER.handle}`);
  await hydrated(page);
  await expect(page.getByText("Indoor")).toBeVisible();
  // Opened by its address, not a press: the link loads a new document, and
  // the coverage figure keeps only pages a spec leaves by `goto`.
  const more = page.getByRole("link", { name: "Show 1 more" });
  await page.goto((await more.getAttribute("href")) ?? "");
  await expect(page.getByRole("link", { name: /more$/u })).toHaveCount(0);

  await page.goto(`/kit/${indoor}`);
  await hydrated(page);
  await expect(page.locator('[data-part="stats"] dt')).toHaveCount(4);
  await expect(page.getByText("Lake tee")).toBeVisible();
});
