/**
 * Back after a log-out, in WebKit (#2452): Safari keeps whole pages for Back
 * on its own terms. `account-change.spec.ts` has the same in Chromium, and
 * why the a11y fixture is not here is in `csp/policy.webkit.spec.ts`.
 */
import { test } from "../support/turnstile-stub";
import { backAfterLogOut, removePieces, seedPieces } from "./account-change";

test.beforeAll(seedPieces);
test.afterAll(removePieces);

test("after a log-out, Back and the closet's address ask for a log-in", async ({
  page,
}) => {
  await backAfterLogOut(page);
});
