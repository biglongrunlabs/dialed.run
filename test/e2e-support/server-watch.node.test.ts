/**
 * What an e2e server's watcher leaves alone (#2567). Its vars are copied
 * into place as it starts (`e2e/support/serve.sh`), macOS can report that
 * copy late, and the Cloudflare plugin restarts the server on any event on
 * them. `npm run dev` still restarts when someone edits one.
 *
 * The real `vite.config.ts`, loaded as Vite loads it.
 */
import { loadConfigFromFile } from "vite";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

async function ignoredWith(home: string | undefined) {
  vi.stubEnv("E2E_SERVER_HOME", home);
  const loaded = await loadConfigFromFile(
    { command: "serve", mode: "development" },
    "vite.config.ts",
  );
  return loaded?.config.server?.watch?.ignored;
}

it("an e2e server does not watch its vars or the Worker's config", async () => {
  expect(await ignoredWith("node_modules/.cache/dialed-e2e/0")).toStrictEqual([
    "**/.wrangler/**",
    "**/ios/**",
    "**/.dev.vars*",
    "**/wrangler.jsonc",
  ]);
});

it("the dev server watches both", async () => {
  expect(await ignoredWith(undefined)).toStrictEqual([
    "**/.wrangler/**",
    "**/ios/**",
  ]);
});
