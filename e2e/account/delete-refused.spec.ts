/**
 * Covers: Delete account's sheet when the server says no (#2442): the wrong
 * password, then too many tries. Only a page shows that each lands on the
 * field, keeps the sheet open and is heard. The accepted deletion is
 * `account.journey.spec.ts`'s, which leaves by a page load.
 */
import { eq } from "drizzle-orm";

import { passwordAttempts } from "../../src/db/schema-core";
import { CURRENT_PASSWORD_WRONG } from "../../src/lib/contracts/garments";
import { nowSeconds } from "../../src/lib/now";
import { expect, test } from "../support/a11y";
import { hydrated } from "../support/demo";
import { signInAsLoggedRunner } from "../support/logged-runner";
import { withLocalDb } from "../support/local-db";
import { deleteOwnRows } from "../support/own-rows";

const RUNNER = { id: "e2e-delete-refused", handle: "delete_refused" };

test("Delete account · a wrong password, then too many tries", async ({
  page,
  afterwards,
}) => {
  const forgetTries = () =>
    withLocalDb(({ core }) =>
      deleteOwnRows(core, RUNNER.id, [passwordAttempts]),
    );
  await signInAsLoggedRunner(page, afterwards, RUNNER);
  afterwards(forgetTries);
  await forgetTries();

  await page.goto("/account/sign-in?deleting=1");
  await hydrated(page);
  const sheet = page.getByRole("dialog", { name: "Delete your account?" });
  const password = sheet.getByLabel("Current password");
  const submit = sheet.getByRole("button", { name: "Delete my account" });
  await password.fill("not the password");
  await submit.click();
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await expect(password).toBeFocused();
  await expect(password).toHaveAccessibleDescription(CURRENT_PASSWORD_WRONG);

  await withLocalDb(({ core }) =>
    core
      .update(passwordAttempts)
      .set({ attempts: 5, windowStartedAt: nowSeconds() })
      .where(eq(passwordAttempts.userId, RUNNER.id)),
  );
  await submit.click();
  await expect(password).toHaveAccessibleDescription(
    /^That's 5 wrong tries\. You can try again at .+\.$/u,
  );
  await expect(sheet).toBeVisible();
});
