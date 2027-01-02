import { setTimeout as wait } from "node:timers/promises";

import type {
  APIResponse,
  BrowserContext,
  Page,
  Request,
  Route,
} from "@playwright/test";

import { beforeActions, test as base } from "./a11y";
import { installWatcher, type Sighting } from "./slow-watch";

/**
 * The journeys on a network as slow as production's (#1252, design 503).
 *
 * In tests a server call answers in a few milliseconds, so a screen that
 * draws in stages shows them only to a runner. Here every call the page
 * makes takes `HOLD_MS` longer, each action waits for a quiet screen, and
 * `slow-watch.ts` reads the page once a frame for what it took back.
 *
 * On for every `*.journey.spec.ts` that runs against the build, which is
 * CI's `e2e (build)` job; its `e2e` job runs the same journeys at full
 * speed. A finding fails the test. Fix the screen, or the watcher's rule
 * when the screen is right: never retry, and never leave a journey out.
 */

const HOLD_MS = 400;

/**
 * How long the page must draw nothing to be quiet, and the longest an
 * action waits for that.
 */
const QUIET_MS = 250;
const QUIET_CAP_MS = 3000;

const IS_SLOW_RUN =
  process.env.E2E_SERVER === "preview" &&
  Number(process.env.DEMO_SLOWMO ?? 0) === 0;

export interface SlowNetwork {
  readonly sightings: () => readonly Sighting[];
  /**
   * Each call the server gave no answer to while a page was open, and why.
   */
  readonly unanswered: () => readonly string[];
}

function isCall(request: Request, origin: string): boolean {
  return (
    request.resourceType() === "fetch" &&
    new URL(request.url()).origin === origin
  );
}

async function dropped(route: Route): Promise<void> {
  try {
    await route.abort();
  } catch {
    // Its page has gone, and the call with it.
  }
}

type Report = (request: Request, reason: string) => void;

/**
 * The first line of what went wrong. The rest is Playwright's call log,
 * which has the request's cookies in it.
 */
function reasonOf(error: unknown): string {
  const said = error instanceof Error ? error.message : String(error);
  return said.split("\n", 1).join("");
}

/**
 * A connection the server closed before it answered, as one kept open too
 * long is.
 */
function isReset(reason: string): boolean {
  return /ECONNRESET|socket hang up/u.test(reason);
}

/**
 * The server's answer. A read whose connection was reset is asked for once
 * more, as a browser does (#2579). A write never is: it may have been done.
 */
async function answerTo(
  route: Route,
  report: Report,
  canRepeat = route.request().method() === "GET",
): Promise<APIResponse> {
  try {
    return await route.fetch({ maxRedirects: 0 });
  } catch (error) {
    const reason = reasonOf(error);
    report(route.request(), reason);
    if (!canRepeat || !isReset(reason)) throw error;
    return answerTo(route, report, false);
  }
}

/**
 * Holds the answer, not the request: a press followed at once by a new page
 * would cancel a held request, and in production the save has already left.
 */
async function holdAnswer(
  route: Route,
  origin: string,
  report: Report,
): Promise<void> {
  if (!isCall(route.request(), origin)) {
    await route.fallback();
    return;
  }
  try {
    const answer = await answerTo(route, report);
    await wait(HOLD_MS);
    await route.fulfill({ response: answer });
  } catch {
    // The page left while its answer was held, or the server gave none,
    // which `answerTo` has reported.
    await dropped(route);
  }
}

/**
 * How long a context's pages have waited on no call, in milliseconds.
 */
type CallsStillFor = () => number;

function watchCalls(context: BrowserContext, origin: string): CallsStillFor {
  const pending = new Set<Request>();
  let stillSince = Date.now();
  context.on("request", (request) => {
    if (isCall(request, origin)) pending.add(request);
  });
  const over = (request: Request): void => {
    if (pending.delete(request)) stillSince = Date.now();
  };
  context.on("requestfinished", over);
  context.on("requestfailed", over);
  return () => (pending.size === 0 ? Date.now() - stillSince : 0);
}

/**
 * Waits until the page has drawn nothing, and waited on no call, for
 * `QUIET_MS`, so an action comes after the last stage of a screen and not
 * between two. Calls count as drawing does, because a loader that makes
 * several in a row waits on none for a moment between two.
 */
async function quiet(page: Page, callsStillFor: CallsStillFor): Promise<void> {
  const giveUpAt = Date.now() + QUIET_CAP_MS;
  try {
    while (!page.isClosed() && Date.now() < giveUpAt) {
      const stillFor = await page.evaluate(
        () => globalThis.__slowStillFor?.() ?? Number.MAX_SAFE_INTEGER,
      );
      if (Math.min(stillFor, callsStillFor()) >= QUIET_MS) break;
      await wait(25);
    }
  } catch {
    // The page navigated under the read; the action waits for the new one.
  }
}

async function startAfresh(page: Page): Promise<void> {
  try {
    await page.evaluate(() => globalThis.__slowActed?.());
  } catch {
    // The page navigated or closed; a new document's watch is fresh.
  }
}

function failOn(sightings: readonly Sighting[]): void {
  if (sightings.length === 0) return;
  const lines = sightings.map(
    ({ flaw, page, what }) => `  ${flaw} · ${page} · ${what}`,
  );
  throw new Error(
    `On a slow network the screen took back what it had shown (design 503):\n${lines.join("\n")}`,
  );
}

export const test = base.extend<{
  /**
   * `journeys` turns it on where the note above says; the fixture's own
   * spec asks for `collect`, which reads a page and fails nothing.
   */
  slowMode: "collect" | "journeys";
  /**
   * The server whose calls are slow. The app's, but in the fixture's spec.
   */
  slowOrigin: string;
  slowNetwork: SlowNetwork;
}>({
  slowMode: ["journeys", { option: true }],
  slowOrigin: async ({ baseURL: appURL = "" }, use) => {
    await use(new URL(appURL).origin);
  },
  slowNetwork: [
    async ({ page, context, slowOrigin: origin, slowMode }, use, testInfo) => {
      const sightings: Sighting[] = [];
      const isSlow = IS_SLOW_RUN && testInfo.project.name === "demo";
      if (!isSlow && slowMode === "journeys") {
        await use({ sightings: () => sightings, unanswered: () => [] });
        return;
      }
      // The held answers and the quiet waits are time the test did not have.
      testInfo.slow();
      const callsStillFor = watchCalls(context, origin);
      await context.exposeBinding("__slowSaw", (_source, seen: Sighting) => {
        sightings.push(seen);
      });
      await context.addInitScript(installWatcher, origin);
      const unanswered: string[] = [];
      // The page can only say that its connection dropped, so the run's log
      // says why.
      const report: Report = (request, reason) => {
        if (context.pages().length === 0) return;
        const { pathname } = new URL(request.url());
        const said = `${request.method()} ${pathname}: ${reason}`;
        unanswered.push(said);
        console.error(`[slow network] no answer to ${said}`);
      };
      const hold = (route: Route): Promise<void> =>
        holdAnswer(route, origin, report);
      await context.route("**/*", hold);
      beforeActions(async () => {
        await quiet(page, callsStillFor);
        await startAfresh(page);
      });
      try {
        await use({
          sightings: () => [...sightings],
          unanswered: () => [...unanswered],
        });
        // The last screen's stages too.
        await quiet(page, callsStillFor);
      } finally {
        beforeActions(undefined);
        await context.unroute("**/*", hold);
      }
      if (slowMode === "journeys") failOn(sightings);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
