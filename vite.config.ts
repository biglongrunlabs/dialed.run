import path from "node:path";

import { defineConfig } from "vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

/**
 * The folder of one browser test worker's server (#461), set by
 * `playwright.config.ts` alone: the server keeps its databases and Vite's
 * cache there, so several run at once from one checkout. Unset, both are
 * where they always are.
 */
const home = process.env.E2E_SERVER_HOME;

const config = defineConfig({
  ...(home !== undefined && { cacheDir: `${home}/vite` }),
  resolve: { tsconfigPaths: true },
  build: {
    /**
     * Each environment's output gets `.vite/license.json`: every package an
     * emitted chunk holds a module of, with its licence file's text. It is
     * what `/open-source` lists (design 151), read by
     * `scripts/open-source-list.ts` at `postbuild` — what the bundles hold,
     * which the lockfile could only over-approximate.
     */
    license: { fileName: ".vite/license.json" },
  },
  server: {
    watch: {
      /**
       * `.wrangler/state` is tens of megabytes of local D1/R2/KV SQLite
       * inside the project root, and it is not source. Watching it is
       * wasted work on every write the app makes.
       *
       * **It is not a fix for R-57 and no version of this comment should
       * claim one.** Vite's watcher was never the mechanism, and neither
       * is the Cloudflare plugin's: the plugin's only `watcher.on("change")`
       * handler restarts on config paths, `.dev.vars` and assets config,
       * and on nothing else — so it does not react to its own persist path
       * either. See R-57 for what that leaves.
       *
       * Vite prepends its own ignores (`.git`, `node_modules`, the cache
       * dir and `test-results`), so this adds to them rather than
       * replacing them.
       */
      // `ios/` (design 375): the iOS app, whose builds write SwiftPM's
      // `.build/` and DerivedData inside the project root.
      //
      // An e2e server's vars are copied into place as it starts
      // (`e2e/support/serve.sh`). macOS can report that copy late, and the
      // Cloudflare plugin restarts on any event on them (#2567).
      ignored: [
        "**/.wrangler/**",
        "**/ios/**",
        ...(home === undefined ? [] : ["**/.dev.vars*", "**/wrangler.jsonc"]),
      ],
    },
  },
  plugins: [
    devtools(),
    cloudflare({
      viteEnvironment: { name: "ssr" },
      ...(home !== undefined && {
        persistState: { path: path.resolve(home, ".wrangler/state") },
      }),
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});

export default config;
