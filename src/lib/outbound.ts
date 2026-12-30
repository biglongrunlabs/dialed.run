import { isLocalHttpOrigin } from "./local-hosts";

/**
 * The one place the app calls the global `fetch` (#2438; `eslint.config.js`
 * allows it in this file alone). Each file that asks an outside service
 * takes its `fetch` as a parameter, and the shell that reads the bindings
 * hands it `outboundFetch(env, "<its name>")`. The files are listed in
 * `eslint/fetch-sinks-data.ts`.
 *
 * In production it is `fetch`. In e2e `OUTBOUND_STAND_IN` is set, and it
 * refuses every address that is not on this machine, at once, naming the
 * host and who asked.
 */

/**
 * The bindings it reads, `unknown` because a binding can be JSON:
 *
 * - `OUTBOUND_STAND_IN` turns refusal on, whatever it is set to. Set to a
 *   server on this machine, it is told of each refusal too.
 * - `BETTER_AUTH_URL`, the app's own address. A deployment's is `https`,
 *   so there the first does nothing.
 */
export type OutboundSettings = Readonly<{
  OUTBOUND_STAND_IN?: unknown;
  BETTER_AUTH_URL?: unknown;
}>;

/**
Where a refusal is told of, on the server `OUTBOUND_STAND_IN` names.
*/
export const REFUSED_PATH = "/refused";

/**
What every refusal says first.
*/
export const OUTBOUND_REFUSED = "No test reaches a real site";

/**
What a refusal calls an address that does not parse, or that names no host.
The address itself is never printed: a runner may have pasted it.
*/
export const NO_HOST = "an address with no host";

/**
How long the stand-in has to hear of a refusal (law 4).
*/
const TELL_TIMEOUT_MS = 2000;

/**
 * `fetch` with nothing refused, looked up at each call so a test's stub of
 * the global is the one called. For a script on a laptop; the app's own
 * code asks for `outboundFetch`.
 */
export const openFetch: typeof fetch = (input, init) => fetch(input, init);

/**
 * The `fetch` that `caller` reaches the network by. The settings are read
 * at each call.
 *
 * While refusal is on, a redirect is handed back rather than followed, so
 * an answer from this machine cannot lead off it.
 */
export function outboundFetch(
  settings: OutboundSettings,
  caller: string,
): typeof fetch {
  return async (input, init) => {
    if (!isRefusing(settings)) return openFetch(input, init);
    const url = URL.parse(input instanceof Request ? input.url : String(input));
    if (url !== null && isLocalHttpOrigin(url.origin)) {
      return openFetch(input, { ...init, redirect: "manual" });
    }
    const host = url === null || url.host === "" ? NO_HOST : url.host;
    await tell(settings.OUTBOUND_STAND_IN, { host, caller });
    throw new TypeError(`${OUTBOUND_REFUSED}: ${caller} asked for ${host}`);
  };
}

function isRefusing(settings: OutboundSettings): boolean {
  const { OUTBOUND_STAND_IN: standIn = "", BETTER_AUTH_URL: own } = settings;
  return standIn !== "" && typeof own === "string" && isLocalHttpOrigin(own);
}

/**
 * Tells the stand-in, so a test fails even where the caller caught the
 * refusal. The host and the caller only: a link can carry a token. A
 * stand-in that is not there leaves the refusal to speak for itself.
 */
async function tell(
  standIn: unknown,
  refusal: Readonly<{ host: string; caller: string }>,
): Promise<void> {
  if (typeof standIn !== "string" || !isLocalHttpOrigin(standIn)) return;
  try {
    await openFetch(new URL(REFUSED_PATH, standIn), {
      method: "POST",
      body: JSON.stringify(refusal),
      signal: AbortSignal.timeout(TELL_TIMEOUT_MS),
    });
  } catch {
    // The refusal is thrown to the caller either way.
  }
}
