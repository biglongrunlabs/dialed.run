/**
 * The styling audit's single states (design 205, #705): each one a review
 * once had to rule on from the code, because no capture reached it. A sheet
 * nobody opened, a photo still loading, a runner a few verdicts in. Seeded,
 * fictional data only, over the dense seed. Runs only in the `audit-*`
 * projects, while `AUDIT_SHOTS` is set, after `dense.audit.spec.ts`; the
 * skill `styling-audit` has the run.
 */
import type { Page } from "@playwright/test";
import { eq, sql } from "drizzle-orm";

import { user } from "../../src/db/schema-auth";
import { userProfiles } from "../../src/db/schema-core";
import { PRIVACY_SETTINGS_CHANGED } from "../../src/modules/onboarding/privacy-review";
import { signInAsOperator } from "../desk/operator";
import { expect, test } from "../support/a11y";
import { signInAsKnownUser } from "../support/known-user";
import { withLocalDb } from "../support/local-db";
import {
  attempt,
  pressAndShoot,
  see,
  settle,
  shoot,
  stopSlowTimers,
} from "./capture";
import { settleRunner } from "./gaps-db";
import {
  MAYA_HANDLE,
  MAYA_ID,
  readSeed,
  servePublicPhotos,
  settleMaya,
} from "./seed-db";

test.use({
  a11yMode: "collect",
  geolocation: { latitude: 41.88, longitude: -87.63 },
  permissions: ["geolocation"],
});
test.describe.configure({ mode: "default" });
test.beforeEach(async ({ page }) => {
  await servePublicPhotos(page);
});

const SERVER_FN = "**/_serverFn/**";

async function asMaya(page: Page): Promise<void> {
  await signInAsKnownUser(page, MAYA_ID, MAYA_HANDLE);
  await settleMaya();
}

test("01 closet: the shade sheet, deleting a piece no run has", async ({
  page,
}) => {
  const seed = readSeed();
  await asMaya(page);
  await see(page, `/closet/edit/${seed.halfZipId}`, "shade");
  await pressAndShoot(
    page,
    page.getByRole("button", { name: /^Exact shade/u }),
    "shade sheet",
  );
  await see(page, `/closet/${seed.unwornId}`, "unworn");
  await pressAndShoot(
    page,
    page.getByRole("button", { name: "Delete", exact: true }),
    "delete confirm, no runs",
  );
});

test("02 settings: Privacy to review", async ({ page }) => {
  await asMaya(page);
  // An account older than Privacy's last change, which has not opened it.
  await withLocalDb(async ({ core }) => {
    await core.batch([
      core
        .update(user)
        .set({
          createdAt: new Date((PRIVACY_SETTINGS_CHANGED - 86_400) * 1000),
        })
        .where(eq(user.id, MAYA_ID)),
      core
        .update(userProfiles)
        .set({ privacySeenAt: sql`NULL` })
        .where(eq(userProfiles.userId, MAYA_ID)),
    ]);
  });
  await see(page, "/onboarding/settings", "review");
});

test("03 the Call, a few verdicts in", async ({ page }) => {
  // A seeded runner with seven entries, under the fifteen the Call needs.
  const id = "audit-r02";
  await signInAsKnownUser(page, id, "priya_trails");
  await settleRunner(id, {
    cityLabel: "Boulder, CO",
    lat: 40.01,
    lng: -105.27,
  });
  await see(page, "/call", "few");
});

test("04 public pages: Retired opened", async ({ page }) => {
  await see(page, `/@${MAYA_HANDLE}`, "retired");
  await pressAndShoot(
    page,
    page.locator("[data-part='piece-fold'] summary"),
    "public profile, retired opened",
  );
});

test("05 an entry: the pager's middle photo, copy link refused", async ({
  page,
}) => {
  const seed = readSeed();
  await asMaya(page);
  await see(page, `/feed/entry/${seed.ownPhotoEntryId}`, "middle");
  await attempt("the pager on a middle photo", async () => {
    // By key, which turns it at every width; only the desk draws arrows.
    await page
      .getByRole("group", { name: "Photos" })
      .getByRole("button", { name: "Delete photo 1" })
      .press("ArrowRight");
    await shoot(page, "pager, a middle photo");
  });
  await see(page, `/feed/entry/${seed.publicEntryId}`, "refused");
  await attempt("copy link refused", async () => {
    await page.evaluate(() => {
      Object.defineProperty(globalThis.navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("refused")) },
      });
    });
    await stopSlowTimers(page);
    const pill = page.getByRole("button", { name: "Copy link" });
    await pill.click({ timeout: 4000 });
    await expect(pill).toHaveAttribute("data-state", "refused");
  });
});

test("06 feed: a photo loading, then slow, failed and offline", async ({
  page,
}) => {
  await asMaya(page);
  await attempt("feed photo loading", async () => {
    const gate = Promise.withResolvers<undefined>();
    await page.route("**/feed/photo/**", async (route) => {
      await gate.promise;
      await route.fallback();
    });
    // Not `see`: the page's load event waits on the held photos.
    await page.goto("/feed?loading=1", { waitUntil: "domcontentloaded" });
    await shoot(page, "feed photo loading");
    gate.resolve(undefined);
    await page.unroute("**/feed/photo/**");
  });
  const openFeed = (): Promise<void> =>
    page
      .getByRole("navigation")
      .getByRole("link", { name: "Feed", exact: true })
      .filter({ visible: true })
      .first()
      .click({ timeout: 5000 });
  await attempt("X3 slow feed", async () => {
    await see(page, "/closet", "slow");
    const gate = Promise.withResolvers<undefined>();
    await page.route(SERVER_FN, async (route) => {
      await gate.promise;
      await route.fallback();
    });
    // Held, not awaited: the loader it starts waits on the gate.
    const opening = openFeed();
    await settle(page);
    await shoot(page, "feed slow");
    gate.resolve(undefined);
    await opening;
  });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await attempt("X2 feed failed", async () => {
    await see(page, "/closet", "failed");
    await page.route(SERVER_FN, (route) =>
      route.fulfill({ status: 500, body: "{}" }),
    );
    await openFeed();
    await expect(page.locator("[data-part='system-state']")).toBeVisible();
    await shoot(page, "feed failed");
  });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await attempt("feed offline", async () => {
    await see(page, "/closet", "offline");
    await page.context().setOffline(true);
    await openFeed();
    await expect(page.locator("[data-part='system-state']")).toBeVisible();
    await shoot(page, "feed offline");
  });
  await page.context().setOffline(false);
});

test("07 a run whose conditions the runner set, its chip switched off", async ({
  page,
}) => {
  const seed = readSeed();
  await asMaya(page);
  await see(page, `/feed/attach/${seed.manualBacklogRunId}`, "set");
  await see(page, `/feed/verdict/${seed.manualEntryId}`, "set");
  await see(page, `/feed/attach/${seed.backlogRunId}`, "chip");
  await pressAndShoot(
    page,
    page.getByRole("button", { name: /matches conditions$/u }),
    "conditions chip off",
  );
});

test("08 desk: approve all, a code's whole list", async ({ page }) => {
  await signInAsOperator(page);
  await see(page, "/desk/review", "all");
  await pressAndShoot(
    page,
    page.getByRole("button", { name: /^Approve all \d+$/u }),
    "approve all sheet",
  );
  await see(page, "/desk/codes", "more");
  await pressAndShoot(
    page,
    page.getByRole("button", { name: /^\+ [\d,]+ more$/u }),
    "a code's runners",
  );
});
