/**
 * Every file that reaches the network, and how (law 4). A table and its
 * types only, apart from `fetch-sinks.ts` so fallow's duplicate check
 * can leave the table's rows alone and still read the code. Each file
 * takes its `fetch` as a parameter. The global one is called in
 * `src/lib/outbound.ts` alone, which `eslint.config.js` holds, and
 * `test/architecture/fetch-sinks.node.test.ts` checks this list against
 * the source both ways.
 *
 * A row says where the requests go, the bound on how long one may take,
 * where the answer is parsed, and what answers for the host in e2e. A new
 * outbound call adds its row in the same pull request; a call that moves
 * edits the row.
 *
 * A sink also names each call it makes and who pays for it. A counted
 * call takes a receipt the rate limiter mints, of the kind the row names,
 * and spends it in the file the row names before it reaches out; an
 * uncounted one says why it needs none, as policy.
 *
 * Paths are repo-relative, as ESLint's `files` takes them.
 */
import type { RateLimitKind } from "../src/lib/contracts/rate-limits.ts";
import type { UncountedReason } from "../src/modules/ops/limits/rate-limit.ts";

/**
Calls that spend a receipt of their kind before they reach out.
*/
interface CountedCall {
  readonly names: readonly string[];
  readonly counted: RateLimitKind;
  /**
  The door in front of the sink that spends the receipt, when the sink does not.
  */
  readonly spentIn?: string;
}

/**
Calls that take no receipt, and the policy that bounds them.
*/
interface UncountedCall {
  readonly names: readonly string[];
  readonly uncounted: UncountedReason;
  readonly bound: string;
}

export type SinkCall = CountedCall | UncountedCall;

/**
 * What answers for a sink's hosts in e2e: the deployment variable that
 * points its calls at a stand-in on this machine
 * (`src/lib/stand-in-origin.ts`), or why there is none.
 */
type StandIn = { readonly movedBy: string } | { readonly notMoved: string };

/**
A file that calls the network itself.
*/
interface FetchSink {
  readonly kind: "sink";
  /**
   * The hosts it calls, as written in the source, or "any public host"
   * for the product page fetch, which follows a runner's link.
   */
  readonly hosts: readonly string[] | "any public host";
  /**
  The file the hosts are written in, when it is not the sink itself.
  */
  readonly hostsIn?: string;
  /**
  What the sink passes to `AbortSignal.timeout(…)`, as written.
  */
  readonly timeout: string;
  /**
   * Where the answer is parsed: "here", or the file that reads what the
   * sink returns.
   */
  readonly parsed: "here" | { readonly by: string };
  /**
   * The name its requests go by when one is refused
   * (`src/lib/outbound.ts`), and the files that read the bindings and
   * hand it that door.
   */
  readonly caller: string;
  readonly handedBy: readonly string[];
  /**
   * The functions in the file that reach out, by who pays for them.
   * The registry's test holds every row to naming them.
   */
  readonly calls?: readonly SinkCall[];
}

export type FetchRow = FetchSink & StandIn;

export const fetchSinks = {
  "src/modules/account/handles/handle-screen.ts": {
    kind: "sink",
    hosts: ["api.openai.com"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "handle-screen",
    handedBy: ["src/modules/account/handles/handle-screen.ts"],
    calls: [
      {
        names: ["screenHandle"],
        counted: "handle-runner",
      },
    ],
  },
  "src/modules/auth/breached-password.ts": {
    kind: "sink",
    hosts: ["api.pwnedpasswords.com"],
    movedBy: "PWNED_PASSWORDS_ORIGIN",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "breached-password",
    handedBy: ["src/modules/auth/instance-parts.ts"],
    calls: [
      {
        names: ["breachVerdict"],
        uncounted: "free",
        bound:
          "Better Auth's router limit, 100 a minute per address; a request carries five hex characters of the password's hash (the range API's k-anonymity)",
      },
    ],
  },
  "src/modules/enrichment/fetch-page.ts": {
    kind: "sink",
    hosts: "any public host",
    notMoved: "the address is a link a runner pasted, not a host of ours",
    timeout: "TIMEOUT_MS",
    parsed: { by: "src/modules/enrichment/consume.ts" },
    caller: "product-page",
    handedBy: ["src/modules/ops/desk/queues.ts"],
    calls: [{ names: ["fetchProductPage"], counted: "page-fetch" }],
  },
  "src/modules/enrichment/firecrawl.ts": {
    kind: "sink",
    hosts: ["api.firecrawl.dev"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "PROXY_TIMEOUT_MS",
    parsed: "here",
    caller: "product-page",
    handedBy: ["src/modules/ops/desk/queues.ts"],
    calls: [{ names: ["scrapeThroughProxy"], counted: "proxy-call" }],
  },
  "src/modules/enrichment/model/chat-completions.ts": {
    kind: "sink",
    hosts: ["api.openai.com", "openrouter.ai"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "options.timeoutMs ?? TIMEOUT_MS",
    parsed: "here",
    caller: "extraction-model",
    handedBy: ["src/modules/enrichment/model/from-env.ts"],
    calls: [{ names: ["createChatCompletionsModel"], counted: "model-call" }],
  },
  "src/modules/ops/edge/turnstile.ts": {
    kind: "sink",
    hosts: ["challenges.cloudflare.com"],
    hostsIn: "src/modules/ops/edge/siteverify.ts",
    movedBy: "TURNSTILE_VERIFY_ORIGIN",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "turnstile",
    handedBy: ["src/modules/ops/edge/turnstile.ts"],
    calls: [
      {
        names: ["verifyTurnstile"],
        uncounted: "free",
        bound: "Cloudflare's siteverify, one per form a visitor submits",
      },
    ],
  },
  "src/modules/ops/speed/vitals-rollup.ts": {
    kind: "sink",
    hosts: ["api.cloudflare.com"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "analytics",
    handedBy: ["src/modules/ops/speed/vitals-rollup.ts"],
    calls: [
      {
        names: ["rollupDepsFromEnv", "analyticsSqlQuery"],
        uncounted: "cron",
        bound:
          "the speed rollup and the link opens' rollup, each on its schedule",
      },
    ],
  },
  "src/modules/runs/garmin/api.ts": {
    kind: "sink",
    hosts: ["personal.connectapi.garmin.com"],
    movedBy: "GARMIN_API_ORIGIN",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "garmin",
    handedBy: ["src/modules/runs/functions.ts"],
    calls: [
      {
        names: ["recentRuns", "fitFile"],
        uncounted: "owner only",
        bound:
          "the Personal API key is the owner's, and the import is offered to nobody else",
      },
    ],
  },
  "src/modules/runs/strava/api.ts": {
    kind: "sink",
    hosts: ["www.strava.com"],
    hostsIn: "src/modules/runs/strava/addresses.ts",
    movedBy: "STRAVA_API_ORIGIN",
    timeout: "FETCH_TIMEOUT_MS",
    parsed: "here",
    caller: "strava",
    handedBy: ["src/modules/runs/strava/api-from-env.ts"],
    calls: [
      {
        names: ["exchangeCode"],
        counted: "strava-connect-runner",
      },
      {
        names: ["revoke"],
        uncounted: "free",
        bound: "one per Strava grant, when it ends",
      },
    ],
  },
  "src/modules/safety/screening/classifier/moderation.ts": {
    kind: "sink",
    hosts: ["api.openai.com"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "10_000",
    parsed: "here",
    caller: "photo-screen",
    handedBy: ["src/modules/safety/screening/classifier/from-env.ts"],
    calls: [
      {
        names: ["classifyImage"],
        counted: "photo-runner",
        spentIn: "src/modules/safety/screening/classifier/from-env.ts",
      },
    ],
  },
  "src/modules/weather/provider/visual-crossing.ts": {
    kind: "sink",
    hosts: ["weather.visualcrossing.com"],
    notMoved: "e2e sets no key for it, and without one nothing is sent",
    timeout: "TIMEOUT_MS",
    parsed: "here",
    caller: "weather",
    handedBy: ["src/modules/weather/provider/index.ts"],
    calls: [
      {
        names: ["observation", "climateNormals", "forecast"],
        counted: "weather-runner",
        spentIn: "src/modules/weather/provider/index.ts",
      },
    ],
  },
} as const satisfies Readonly<Record<string, FetchRow>>;

/**
 * Sinks that reach out through a platform binding, not `fetch`, and
 * take a receipt: named here too, so every receipt spent in `src` has a
 * row. The edge purge spends the Worker's share of the account's purge
 * allowance through `cache.purge`.
 */
export const bindingSinks = {
  "src/modules/ops/public-web/edge-purge.ts": {
    binding: "cache",
    calls: [{ names: ["purgeTags"], counted: "purge-runner" }],
  },
} as const satisfies Readonly<
  Record<
    string,
    { readonly binding: string; readonly calls: readonly SinkCall[] }
  >
>;
