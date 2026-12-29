import { expect, test } from "./a11y";
import { hydrated } from "./hydrated";

const PROBE = "/__hydrated-probe";

/**
 * A page that hydrates as the Closet does, with a wide gap between the
 * stamp and the render that drops the no-script Apply buttons.
 */
const DROPS_APPLY_LATE = `<!doctype html>
<html lang="en"><head><title>Probe</title></head>
<body><main>
  <h1>Probe</h1>
  <form method="get"><button type="submit" style="width:60px;height:60px">Apply</button></form>
  <form method="get"><button type="submit" style="width:60px;height:60px">Apply</button></form>
  <script type="module">
    document.documentElement.dataset.hydrated = "true";
    setTimeout(() => {
      for (const form of document.querySelectorAll("form")) form.remove();
    }, 1500);
  </script>
</main></body></html>`;

test.use({ a11yMode: "collect" });

test("a hydrated page has dropped its no-script Apply buttons", async ({
  page,
  a11y,
}) => {
  await page.route(`**${PROBE}`, (route) =>
    route.fulfill({ contentType: "text/html", body: DROPS_APPLY_LATE }),
  );
  await page.goto(PROBE);
  await hydrated(page);
  await a11y.checkNow();
  expect(a11y.findings()).toStrictEqual([]);
});
