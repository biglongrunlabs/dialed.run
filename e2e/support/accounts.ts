import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { serverHome, workerIndex } from "./worker-server";

/**
 * The demo accounts, created once per run before any demo is recorded.
 *
 * **Why these exist: the signup form is not what a reviewer came to
 * watch.** Every demo needs a session, only `auth` is *about* getting one,
 * and at the demo project's 1800ms pacing the six-action signup block is
 * ~11 seconds at the head of every video. Playwright's `storageState`
 * moves it into a setup project, which records nothing.
 *
 * **One account each, never a shared one.** `closet` asserts "Nothing in
 * here yet", `verdict` seeds rows owned by its own user, and `feed` builds
 * a follower graph — a single shared login would leak state between
 * journeys, and a file's place in the run decides which leak it sees.
 */
export const DEMO_ACCOUNTS = [
  "closet",
  "feed",
  "run-logging",
  "verdict",
  "onboarding",
  // 106's journey blocks a runner and then unblocks them, which is state
  // the feed account's follower graph must not inherit.
  "safety",
  // 163's journey turns a public profile on, which the feed and verdict
  // accounts' pages must not inherit.
  "public-pages",
  // 185's journey pins the dark theme on the account and the device,
  // which no other journey's screens may inherit.
  "theme",
  // A PR's throwaway demo (`e2e/scratch/`, design 180): a fresh runner
  // each run, which the scratch spec seeds straight to the state it shows.
  "scratch",
] as const;
export type DemoAccount = (typeof DEMO_ACCOUNTS)[number];

/**
 * **Outside the source tree, and that is the whole point.**
 *
 * These hold live session cookies for a local dev database, so they are
 * not committed — but gitignoring them is not enough. Vite watches the
 * project root, and writing five files under `e2e/` mid-run made the dev
 * server hot-reload *during* a paced demo: React Fast Refresh remounted
 * the tap list and reset its state, so taps already made silently
 * disappeared. It failed differently every run — two taps lost, then one,
 * then three — because it is a race between the watcher's debounce and
 * the pacing, and the unpaced suite finished before the reload landed.
 *
 * `node_modules` is the one directory Vite ignores by default, so the
 * state goes there, in the folder of the server the account was signed up
 * on (`./worker-server`): a session is only good on its own server, so each
 * worker has a set. Nothing else in the harness writes inside the watched
 * tree while a test is running.
 */
function authFile(name: string, worker: number): string {
  return path.join(serverHome(worker), "auth", `${name}.json`);
}

/**
 * The saved session of `account` on this worker's server, or on `worker`'s.
 */
export function storageStateFor(
  account: DemoAccount,
  worker = workerIndex(),
): string {
  return authFile(account, worker);
}

/**
 * Where the setup writes the addresses it signed up on `worker`'s server.
 */
export function accountsFile(worker = workerIndex()): string {
  return authFile("accounts", worker);
}

const accountsSchema = z.record(z.string(), z.string());

/**
 * The address the setup signed this demo up with.
 *
 * **Per-run unique, not a fixed address, and that is a cleanup decision.**
 * A fixed one would have to be deleted before each run, and while `session`
 * and `account` cascade from `user`, nothing in `schema-core` references it
 * — so "delete the user" would leave `user_profiles`, `wardrobe_items`,
 * `runs` and the rest behind, and the tables to name would grow with the
 * schema. A fresh address is free and cannot leave a demo looking at the
 * last run's closet.
 *
 * Read at call time rather than at module load: the file is written by the
 * setup project, which runs after these modules are imported.
 */
export function accountEmail(account: DemoAccount): string {
  const raw: unknown = JSON.parse(readFileSync(accountsFile(), "utf8"));
  // Parsed rather than cast: this file is written by another process and is
  // `unknown` until something checks it, which is the same rule the app
  // follows at every other trust boundary.
  const found = accountsSchema.safeParse(raw).data?.[account];
  if (typeof found !== "string") {
    throw new TypeError(
      `No demo account for "${account}" in ${accountsFile()}. Run the demo-setup project first.`,
    );
  }
  return found;
}
