/**
 * How each server under test learns where its Garmin stub is, and its own
 * address (plan 160, step 9; design 516).
 *
 * Every worker's server has a stub of its own (`../support/worker-server`).
 * Handing its address over is the awkward half, because the Worker reads
 * `GARMIN_API_ORIGIN` and the other stand-ins' settings from a vars file and never from the process environment while a `.dev.vars` exists
 * (https://developers.cloudflare.com/workers/development-testing/environment-variables/).
 * So each server gets a vars file of its own, written here into its folder
 * and put where the server looks by `../support/serve.sh`:
 *
 * - **dev** — `CLOUDFLARE_ENV=e2e-0` makes the Vite plugin load
 *   `.dev.vars.e2e-0` *instead of* `.dev.vars`. There is no such
 *   environment in `wrangler.jsonc`, so the top-level config applies
 *   unchanged and Wrangler warns "No environment found" once at startup.
 * - **preview** — `vite preview` ignores `CLOUDFLARE_ENV` and reads the
 *   `.dev.vars` beside the built `wrangler.json`, of which each server has
 *   a copy.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { WorkerServer } from "../support/worker-server";

/**
Where `npm run build` writes the Worker's vars for `vite preview`.
*/
const BUILT_DEV_VARS = "dist/server/.dev.vars";

/**
 * What a server's own vars say in place of the shared file's:
 *
 * - the stub, for each service it answers: Garmin's Personal API,
 *   Turnstile's siteverify (#1501), Strava's revoke and the
 *   breached-password range (#2438). It listens on 127.0.0.1 alone, so
 *   that is the address given;
 * - the stub again, as what the app's server tells of each real site it
 *   refused to ask (`src/lib/outbound.ts`);
 * - the server's own address, which Better Auth refuses a sign-in without,
 *   and which the stand-ins are honoured only beside
 *   (`src/lib/stand-in-origin.ts`);
 * - blank, the keys of the services with no stand-in, so a laptop whose
 *   `.dev.vars` holds real ones sends as little as CI does: nothing.
 *   Google's two are left alone: blank ones would turn its log-in on
 *   (`googleCredentials`), and a spec that presses its button answers the
 *   press itself.
 */
export function ownVariables(
  server: WorkerServer,
): Readonly<Record<string, string>> {
  const stub = `http://127.0.0.1:${String(server.stubPort)}`;
  return {
    GARMIN_API_ORIGIN: stub,
    PWNED_PASSWORDS_ORIGIN: stub,
    STRAVA_API_ORIGIN: stub,
    TURNSTILE_VERIFY_ORIGIN: stub,
    OUTBOUND_STAND_IN: stub,
    BETTER_AUTH_URL: server.origin,
    ANALYTICS_SQL_TOKEN: "",
    FIRECRAWL_API_KEY: "",
    OPENAI_API_KEY: "",
    SENTRY_DSN: "",
    VISUAL_CROSSING_API_KEY: "",
  };
}

/**
The name a dotenv line sets, as written before its `=`.
*/
function keyOf(line: string): string {
  return (line.split("=", 1)[0] ?? "").trim();
}

/**
`vars` (dotenv text) with each of `own` set to its value.
*/
export function withOwnVariables(
  vars: string,
  own: Readonly<Record<string, string>>,
): string {
  const kept = vars
    .split("\n")
    .filter((line) => !Object.hasOwn(own, keyOf(line)));
  while (kept.length > 0 && kept.at(-1)?.trim() === "") kept.pop();
  return [
    ...kept,
    ...Object.entries(own).map(([key, value]) => `${key}=${value}`),
    "",
  ].join("\n");
}

/**
 * Writes the vars of `server`, a dev server or one over the build, into
 * its folder, and returns the Cloudflare environment dev reads them by.
 */
export function writeServerVariables(
  kind: "dev" | "preview",
  server: WorkerServer,
): string {
  const source = kind === "preview" ? BUILT_DEV_VARS : ".dev.vars";
  const vars = existsSync(source) ? readFileSync(source, "utf8") : "";
  mkdirSync(server.home, { recursive: true });
  writeFileSync(
    path.join(server.home, ".dev.vars"),
    `# Written by e2e/garmin/stub-origin.ts from ${source}; edit that instead.\n${withOwnVariables(vars, ownVariables(server))}`,
  );
  return `e2e-${String(server.index)}`;
}
