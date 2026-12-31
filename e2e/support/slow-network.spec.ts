import { createServer } from "node:http";

import type { Page } from "@playwright/test";

import { expect, test } from "./slow-network";
import type { Flaw } from "./slow-watch";

/**
 * The slow network's own check (design 503): for each thing the watcher
 * looks for, a page that does it, so a green journey means the screen was
 * watched and not that nothing looked. Then the pages it must let pass.
 *
 * Served by `page.route` on the app's origin, the only one it watches.
 */
test.use({ a11yMode: "collect", slowMode: "collect" });

const PROBE = "/__slow-probe";
const NEXT = "/__slow-probe-next";

async function serve(page: Page, script: string): Promise<void> {
  await page.route(`**${NEXT}`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><title>Next</title><main>Next</main>',
    }),
  );
  await page.route(`**${PROBE}`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Probe</title>
<main><section aria-label="Weather" id="block">12 degrees</section>
<button type="button" id="save">Save</button><div id="place"></div></main>
<script>
const block = document.querySelector("#block");
const save = document.querySelector("#save");
const place = document.querySelector("#place");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failure = () => { place.innerHTML = '<p data-part="failure-band">It dropped.</p>'; };
${script}
</script>`,
    }),
  );
  await page.goto(PROBE);
}

const SAVE_THEN_REST = `
  save.setAttribute("aria-busy", "true");
  await wait(60);
  save.removeAttribute("aria-busy");
  await wait(60);`;

const FAULTS: readonly (readonly [string, Flaw, string])[] = [
  [
    "a block that had a value waits again",
    "back to waiting",
    `save.onclick = async () => {
      block.textContent = "14 degrees";
      await wait(60);
      block.setAttribute("aria-busy", "true");
    };`,
  ],
  [
    "a block's words change and change back",
    "flipped back",
    `save.onclick = async () => {
      block.textContent = "14 degrees";
      await wait(60);
      block.textContent = "9 degrees";
      await wait(60);
      block.textContent = "14 degrees";
    };`,
  ],
  [
    "a button rests before the router changes the page",
    "rest before leaving",
    `save.onclick = async () => {${SAVE_THEN_REST}
      history.pushState({}, "", "${NEXT}");
    };`,
  ],
  [
    "a button rests before a new document loads",
    "rest before leaving",
    `save.onclick = async () => {${SAVE_THEN_REST}
      location.assign("${NEXT}");
    };`,
  ],
  [
    "a failure comes and goes",
    "failure flashed",
    `save.onclick = async () => {
      failure();
      await wait(60);
      place.replaceChildren();
    };`,
  ],
];

for (const [title, flaw, script] of FAULTS) {
  test(`says so when ${title}`, async ({ page, slowNetwork }) => {
    await serve(page, script);
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(() => slowNetwork.sightings().map((seen) => seen.flaw))
      .toContain(flaw);
    expect(new Set(slowNetwork.sightings().map((seen) => seen.flaw))).toEqual(
      new Set([flaw]),
    );
  });
}

const SOUND: readonly (readonly [string, string])[] = [
  [
    "a press that starts a load",
    `save.onclick = async () => {
      block.setAttribute("aria-busy", "true");
      await wait(60);
      block.textContent = "14 degrees";
      block.removeAttribute("aria-busy");
    };`,
  ],
  [
    "a page left with its failure showing",
    `save.onclick = async () => {
      failure();
      await wait(60);
      history.pushState({}, "", "${NEXT}");
      await wait(60);
      place.replaceChildren();
    };`,
  ],
  [
    "a button that works until the page changes",
    `save.onclick = async () => {
      save.setAttribute("aria-busy", "true");
      await wait(60);
      history.pushState({}, "", "${NEXT}");
      save.remove();
    };`,
  ],
];

for (const [title, script] of SOUND) {
  test(`lets pass ${title}`, async ({ page, slowNetwork }) => {
    await serve(page, script);
    await page.getByRole("button", { name: "Save" }).click();
    // An action of the test's own waits for all of it.
    await page.mouse.wheel(0, 1);

    expect(slowNetwork.sightings()).toEqual([]);
  });
}

test("lets pass a button that rested on a page the test then left", async ({
  page,
  slowNetwork,
}) => {
  await serve(page, `save.onclick = async () => {${SAVE_THEN_REST}};`);
  await page.getByRole("button", { name: "Save" }).click();
  await page.goto(NEXT);
  await page.mouse.wheel(0, 1);

  expect(slowNetwork.sightings()).toEqual([]);
});

test("holds an answer, and the next action waits for what it draws", async ({
  page,
}) => {
  await serve(
    page,
    `save.onclick = async () => {
      const asked = performance.now();
      await fetch("/robots.txt");
      const took = performance.now() - asked;
      // A gap between two calls is not the end of them.
      await wait(100);
      await fetch("/robots.txt");
      await wait(100);
      block.textContent = took >= 400 ? "Held" : "Not held";
    };
    block.onclick = () => { place.textContent = "Pressed on " + block.textContent; };`,
  );
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("region", { name: "Weather" }).click();

  await expect(page.locator("#place")).toHaveText("Pressed on Held");
});

/**
 * The tests below are on a server of their own, which closes the connection
 * on the first call its page makes, and answers every one after. `/calls`
 * is what reached it, by method.
 */
const onReset = test.extend({
  slowOrigin: async ({ baseURL: appURL = "" }, use) => {
    const calls: string[] = [];
    const answers: Record<string, () => string> = {
      "/": () => CALLER,
      "/call": () => "Answered",
      "/calls": () => calls.join(" "),
    };
    const server = createServer((request, response) => {
      if (request.url === "/call") calls.push(String(request.method));
      if (request.url === "/call" && calls.length === 1) {
        request.socket.resetAndDestroy();
        return;
      }
      response.writeHead(200, { "content-type": "text/html" });
      response.end(answers[String(request.url)]?.());
    });
    const { hostname } = new URL(appURL);
    await new Promise<void>((resolve) => {
      server.listen(0, hostname, resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("the resetting server has no port");
    }
    await use(`http://${hostname}:${String(address.port)}`);
    server.closeAllConnections();
    server.close();
  },
});

const CALLER = `<!doctype html><html lang="en"><title>Reset</title>
<main><button type="button">GET</button><button type="button">POST</button>
<p id="said"></p></main>
<script>
const said = document.querySelector("#said");
document.querySelector("main").onclick = async ({ target }) => {
  try {
    const answer = await fetch("/call", { method: target.textContent });
    said.textContent = await answer.text();
  } catch {
    said.textContent = "Dropped";
  }
};
</script></html>`;

const RESETS: readonly (readonly [string, string, string, string])[] = [
  ["asks again for a read", "GET", "Answered", "GET GET"],
  ["does not ask again for a write", "POST", "Dropped", "POST"],
];

for (const [title, method, said, calls] of RESETS) {
  onReset(
    `${title} whose connection was reset, and says why`,
    async ({ page, slowNetwork, slowOrigin }) => {
      await page.goto(slowOrigin);
      await page.getByRole("button", { name: method }).click();

      await expect(page.locator("#said")).toHaveText(said);
      const reached = await page.request.get(`${slowOrigin}/calls`);
      expect(await reached.text()).toBe(calls);
      expect(slowNetwork.unanswered()).toEqual([
        `${method} /call: route.fetch: read ECONNRESET`,
      ]);
    },
  );
}
