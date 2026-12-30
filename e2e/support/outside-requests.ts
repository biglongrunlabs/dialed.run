import type { BrowserContext, Request } from "@playwright/test";
import { z } from "zod";

import { REFUSED_PATH } from "../../src/lib/outbound";
import { test as base } from "./csp-violations";
import { serverBeside, workerIndex } from "./worker-server";

/**
 * No e2e test reaches a real site (#2438): one that asks for one fails,
 * with the site's name, whoever asked.
 *
 * - **The browser.** `playwright.config.ts` sends everything but this
 *   machine to a proxy that is not there, so a request for a real site
 *   fails at once. This listens for that failure. A request a spec answers
 *   or aborts itself (`page.route`), and one the page's own policy blocks,
 *   never gets that far, so neither counts.
 * - **The app's server.** `src/lib/outbound.ts` refuses it and tells the
 *   worker's stub, whose list this reads as the test ends. What a queue
 *   does later can land on the next test; the caller's name says whose it
 *   is.
 *
 * A proxy and not `context.route`, which makes Playwright intercept every
 * request and slows each page load (`./turnstile-stub.ts`).
 */

/**
How Chromium and WebKit each say that the proxy was not there.
*/
const NO_PROXY: ReadonlySet<string> = new Set([
  "net::ERR_PROXY_CONNECTION_FAILED",
  "Could not connect to the server.",
]);

const THIS_MACHINE: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

/**
 * The endings no real site has (RFC 2606). A spec pastes a link on one when
 * it wants a read that fails, as `closet.journey.spec.ts` does: the request
 * is refused like any other, and the test does not fail for it.
 */
const NOBODYS: readonly string[] = [".invalid", ".example", ".test"];

function isNobodys(host: string): boolean {
  const name = host.replace(/:\d+$/u, "");
  return NOBODYS.some((ending) => name.endsWith(ending));
}

/**
The host a failed request was for, when it was for a real site.
*/
export function outsideHostOf(
  url: string,
  errorText: string | undefined,
): string | undefined {
  if (errorText === undefined || !NO_PROXY.has(errorText)) return undefined;
  const { host, hostname } = new URL(url);
  return THIS_MACHINE.has(hostname) || isNobodys(host) ? undefined : host;
}

/**
 * Starts watching `context`. What it gives back ends the watch, and
 * answers with a line for each real site a page asked for. The fixture
 * below watches the test's own context; a helper that makes one of its own
 * (`signUpRunner`) watches it with this.
 */
export function watchOutsideRequests(context: BrowserContext): () => string[] {
  const hosts = new Set<string>();
  const onFailed = (request: Request): void => {
    const host = outsideHostOf(request.url(), request.failure()?.errorText);
    if (host !== undefined) hosts.add(host);
  };
  context.on("requestfailed", onFailed);
  return () => {
    context.off("requestfailed", onFailed);
    return [...hosts].map((host) => `the browser asked for ${host}`);
  };
}

const refusalSchema = z.object({ host: z.string(), caller: z.string() });

/**
Each of the stub's refusals of a real site as a line, from the list it
answers with.
*/
export function refusalLines(answer: unknown): string[] {
  return z
    .array(z.string())
    .parse(answer)
    .map((sent) => refusalSchema.parse(JSON.parse(sent)))
    .filter(({ host }) => !isNobodys(host))
    .map(({ host, caller }) => `the server's ${caller} asked for ${host}`);
}

/**
Throws when there is a line, naming each once.
*/
export function failOnOutside(lines: readonly string[]): void {
  if (lines.length === 0) return;
  throw new Error(
    [
      "No test reaches a real site (#2438). In this one:",
      ...new Set(lines.map((line) => `  ${line}`)),
      "Answer it on this machine: a stand-in in e2e/garmin/stub-server.ts, or page.route in the spec.",
    ].join("\n"),
  );
}

async function refusedServerRequests(appURL: string): Promise<string[]> {
  const { stubPort } = serverBeside(appURL, workerIndex());
  const response = await fetch(
    `http://127.0.0.1:${String(stubPort)}${REFUSED_PATH}`,
  );
  return refusalLines(await response.json());
}

/**
 * On the CSP watch (`./csp-violations.ts`), so every spec that imports
 * `test` from `a11y.ts`, `demo.ts`, `walkthrough.ts` or
 * `turnstile-stub.ts` carries both.
 */
export const test = base.extend<{ outsideRequests: undefined }>({
  outsideRequests: [
    async ({ context, baseURL: appURL = "" }, use) => {
      const endWatch = watchOutsideRequests(context);
      await use(undefined);
      const refused = await refusedServerRequests(appURL);
      failOnOutside([...endWatch(), ...refused]);
    },
    { auto: true },
  ],
});
