/**
 * Every file that asks an outside service asks through the door
 * (`src/lib/outbound.ts`, #2438), by the name its registry row gives
 * (`eslint/fetch-sinks-data.ts`). With refusal on, as each e2e server has
 * it, each is run as the Worker builds it, and the stand-in hears its name
 * even where the caller goes on without an answer. Garmin's door is made
 * in `runs/functions.ts`, which no test can import: its journey asks
 * through it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { env } from "../../src/env";
import { handleScreenFromEnv } from "../../src/modules/account/handles/handle-screen";
import { sharedParts } from "../../src/modules/auth/instance-parts";
import { fetchProductPage } from "../../src/modules/enrichment/fetch-page";
import { extractionModelFromEnv } from "../../src/modules/enrichment/model/from-env";
import { enrichmentDeps } from "../../src/modules/ops/desk";
import { verifyTurnstileToken } from "../../src/modules/ops/edge";
import { Uncounted } from "../../src/modules/ops/limits";
import { analyticsSqlQuery } from "../../src/modules/ops/speed/vitals-rollup";
import { stravaApiFromEnv } from "../../src/modules/runs/strava/api-from-env";
import { classifierFromEnv } from "../../src/modules/safety/screening/classifier/from-env";
import { weatherProvider } from "../../src/modules/weather/provider";

const REFUSING: Readonly<Record<string, string>> = {
  OUTBOUND_STAND_IN: "http://127.0.0.1:3900",
  BETTER_AUTH_URL: "http://localhost:3000",
  STRAVA_CLIENT_ID: "id",
  STRAVA_CLIENT_SECRET: "secret",
  TURNSTILE_SECRET_KEY: "secret",
};

const uncounted = () => new Uncounted("cron");

const CALLERS: readonly (readonly [
  caller: string,
  host: string,
  ask: () => Promise<unknown> | undefined,
])[] = [
  [
    "handle-screen",
    "api.openai.com",
    () => handleScreenFromEnv(vi.fn())(uncounted(), "big_mood"),
  ],
  [
    "breached-password",
    "api.pwnedpasswords.com",
    () => sharedParts().passwordScreen.verdict("correct horse"),
  ],
  [
    "product-page",
    "shop.example",
    () => enrichmentDeps().fetchImpl("https://shop.example/p"),
  ],
  [
    "extraction-model",
    "api.openai.com",
    () =>
      extractionModelFromEnv()?.extract(
        new Uncounted("operator"),
        "100% merino",
        {
          url: "https://shop.example/p",
        },
      ),
  ],
  [
    "turnstile",
    "challenges.cloudflare.com",
    () =>
      verifyTurnstileToken({
        token: "t".repeat(40),
        remoteIp: undefined,
        hostname: "localhost",
        action: undefined,
      }),
  ],
  ["analytics", "api.cloudflare.com", () => analyticsSqlQuery()?.("SELECT 1")],
  ["strava", "www.strava.com", () => stravaApiFromEnv()?.revoke("t")],
  [
    "photo-screen",
    "api.openai.com",
    () =>
      classifierFromEnv()?.(uncounted(), {
        bytes: new Uint8Array([1]),
        contentType: "image/jpeg",
      }),
  ],
  [
    "weather",
    "weather.visualcrossing.com",
    () => weatherProvider().observation(uncounted(), 1, 1, new Date(0)),
  ],
];

describe("every caller, refused", () => {
  const was = new Map<string, unknown>();

  beforeEach(() => {
    for (const [name, value] of Object.entries(REFUSING)) {
      was.set(name, Reflect.get(env, name));
      Reflect.set(env, name, value);
    }
  });

  afterEach(() => {
    for (const [name, value] of was) {
      if (value === undefined) Reflect.deleteProperty(env, name);
      else Reflect.set(env, name, value);
    }
    vi.restoreAllMocks();
  });

  it.each(CALLERS)("%s is named, asking for %s", async (caller, host, ask) => {
    const told = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response()));

    await Promise.allSettled([ask()]);

    expect(told.mock.calls.map(([, init]) => init?.body)).toStrictEqual([
      JSON.stringify({ host, caller }),
    ]);
  });

  it.each(["https://localhost/p", "https://127.0.0.1/p", "http://localhost/p"])(
    "leaves a pasted %s to the page fetch, which refuses it before the door",
    async (link) => {
      const asked = vi.spyOn(globalThis, "fetch");
      await expect(
        fetchProductPage(link, new Uncounted("owner only"), {
          claimProxy: () => Promise.resolve(undefined),
          fetchImpl: enrichmentDeps().fetchImpl,
        }),
      ).rejects.toThrow(/^Refusing a (?:private or local host|non-https URL)/u);
      expect(asked).not.toHaveBeenCalled();
    },
  );
});
