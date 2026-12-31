import type { Page } from "@playwright/test";

/**
 * Waits for React to attach: `html[data-hydrated]`, stamped in an effect
 * (`src/ui/use-hydrated.ts`). A fill that lands before it is silently reset.
 *
 * Then for the Closet's Apply buttons to go. They send its sort and range
 * with no script, and `useIsHydrated` takes them away one render after the
 * stamp. Sort and range each have one, so a page checked between the two
 * says "Apply" twice.
 */
export async function hydrated(page: Page): Promise<void> {
  await page
    .locator('html[data-hydrated="true"]')
    .waitFor({ state: "attached" });
  await page
    .locator('form[method="get"] button[type="submit"]')
    .getByText("Apply", { exact: true })
    .first()
    .waitFor({ state: "detached" });
}
