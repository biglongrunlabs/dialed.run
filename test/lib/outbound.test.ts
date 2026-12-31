import { afterEach, describe, expect, it, vi } from "vitest";

import { openFetch, outboundFetch } from "../../src/lib/outbound";

/**
 * The one door to the network (#2438): production's `fetch`, and in e2e a
 * refusal of every address that is not on this machine.
 */

const STUB = "http://127.0.0.1:3900";
const OWN = "http://localhost:3000";
const REFUSING = { OUTBOUND_STAND_IN: STUB, BETTER_AUTH_URL: OWN };

function stubbedGlobal() {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response("answered")));
}

async function refusalOf(
  door: typeof fetch,
  address: RequestInfo | URL,
): Promise<unknown> {
  try {
    await door(address);
  } catch (error) {
    return error;
  }
  return undefined;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the door with nothing set to refuse", () => {
  it.each([
    ["nothing is set", {}],
    ["the setting is blank", { OUTBOUND_STAND_IN: "", BETTER_AUTH_URL: OWN }],
    [
      "the app is a deployment",
      { OUTBOUND_STAND_IN: STUB, BETTER_AUTH_URL: "https://app.example" },
    ],
    ["the app's own address is not text", { ...REFUSING, BETTER_AUTH_URL: 1 }],
  ])("is fetch, options and all, when %s", async (_case, settings) => {
    const global = stubbedGlobal();
    const init = { method: "POST", body: "b" };

    const response = await outboundFetch(settings, "strava")(
      "https://www.strava.com/oauth/token",
      init,
    );

    expect(await response.text()).toBe("answered");
    expect(global.mock.calls).toStrictEqual([
      ["https://www.strava.com/oauth/token", init],
    ]);
  });

  it("reads the settings at each call", async () => {
    stubbedGlobal();
    const settings: { OUTBOUND_STAND_IN?: string; BETTER_AUTH_URL: string } = {
      BETTER_AUTH_URL: OWN,
    };
    const door = outboundFetch(settings, "strava");
    expect(await refusalOf(door, "https://a.example/")).toBeUndefined();

    settings.OUTBOUND_STAND_IN = STUB;

    expect(await refusalOf(door, "https://a.example/")).toBeInstanceOf(
      TypeError,
    );
  });
});

describe("the door refusing", () => {
  it.each([
    ["a string", "https://shop.example:8443/p?token=secret"],
    ["a URL", new URL("https://shop.example:8443/p?token=secret")],
    ["a Request", new Request("https://shop.example:8443/p?token=secret")],
  ])(
    "refuses a real site given as %s, and tells the stand-in its host and caller alone",
    async (_case, address) => {
      const global = stubbedGlobal();

      const error = await refusalOf(
        outboundFetch(REFUSING, "product-page"),
        address,
      );

      expect(error).toStrictEqual(
        new TypeError(
          "No test reaches a real site: product-page asked for shop.example:8443",
        ),
      );
      expect(global).toHaveBeenCalledTimes(1);
      const [to, init] = global.mock.calls[0] ?? [];
      expect(to).toStrictEqual(new URL(`${STUB}/refused`));
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init).toMatchObject({
        method: "POST",
        body: '{"host":"shop.example:8443","caller":"product-page"}',
      });
    },
  );

  it.each([
    ["does not parse", "token"],
    ["names no host", "to:ken@"],
  ])("says only that when an address %s", async (_case, address) => {
    stubbedGlobal();
    const error = await refusalOf(outboundFetch(REFUSING, "weather"), address);
    expect(error).toStrictEqual(
      new TypeError(
        "No test reaches a real site: weather asked for an address with no host",
      ),
    );
  });

  it.each([
    "http://localhost.example/",
    "http://localhost@shop.example/",
    "https://localhost/",
    "https://10.0.0.1/",
  ])("does not take %s for this machine", async (address) => {
    stubbedGlobal();
    expect(
      await refusalOf(outboundFetch(REFUSING, "weather"), address),
    ).toBeInstanceOf(TypeError);
  });

  it.each([`${STUB}/range/ABCDE`, "http://localhost:3000/x"])(
    "asks this machine at %s, and hands a redirect back unfollowed",
    async (address) => {
      const global = stubbedGlobal();
      const signal = AbortSignal.timeout(1000);

      await outboundFetch(REFUSING, "breached-password")(address, {
        redirect: "follow",
        signal,
      });

      expect(global.mock.calls).toStrictEqual([
        [address, { redirect: "manual", signal }],
      ]);
    },
  );

  it.each([
    ["not an address", "1"],
    ["a real site", "https://collector.example"],
    ["not text", { origin: STUB }],
  ])(
    "still refuses when the setting is %s, and tells nobody",
    async (_case, standIn) => {
      const global = stubbedGlobal();
      const settings = { ...REFUSING, OUTBOUND_STAND_IN: standIn };
      expect(
        await refusalOf(
          outboundFetch(settings, "weather"),
          "https://a.example",
        ),
      ).toStrictEqual(
        new TypeError(
          "No test reaches a real site: weather asked for a.example",
        ),
      );
      expect(global).not.toHaveBeenCalled();
    },
  );

  it("refuses all the same when the stand-in is not there to be told", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no stand-in"));
    expect(
      await refusalOf(outboundFetch(REFUSING, "weather"), "https://a.example"),
    ).toStrictEqual(
      new TypeError("No test reaches a real site: weather asked for a.example"),
    );
  });
});

describe("the open fetch", () => {
  it("calls the global of the moment", async () => {
    const global = stubbedGlobal();
    await openFetch("https://a.example/", { method: "HEAD" });
    expect(global.mock.calls).toStrictEqual([
      ["https://a.example/", { method: "HEAD" }],
    ]);
  });
});
