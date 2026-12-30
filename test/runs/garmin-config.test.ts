import { describe, expect, it } from "vitest";

import type { GarminVars } from "../../src/modules/runs/garmin/config";
import { garminConfigFor } from "../../src/modules/runs/garmin/config";

const GARMIN = "https://personal.connectapi.garmin.com";

/**
The bindings as the Worker hands them: an unset secret is absent, not
undefined.
*/
function varsOf(
  key: string | undefined,
  owner: string | undefined,
  origin?: string,
): GarminVars {
  return {
    ...(key !== undefined && { GARMIN_API_KEY: key }),
    ...(owner !== undefined && { GARMIN_OWNER_USER_ID: owner }),
    ...(origin !== undefined && { GARMIN_API_ORIGIN: origin }),
  };
}

/**
Where the import asks, on an app at `ownAddress`.
*/
function originFor(
  origin: string | undefined,
  ownAddress: string,
): string | undefined {
  const vars = {
    ...varsOf("key", "owner", origin),
    BETTER_AUTH_URL: ownAddress,
  };
  return garminConfigFor(vars, "owner")?.origin;
}

describe("garminConfigFor", () => {
  it("is the owner's, with the key", () => {
    expect(garminConfigFor(varsOf("key", "owner"), "owner")).toEqual({
      apiKey: "key",
      ownerUserId: "owner",
      origin: GARMIN,
    });
  });

  it("is nobody else's", () => {
    expect(garminConfigFor(varsOf("key", "owner"), "someone")).toBeUndefined();
  });

  it("points at a stub only when told to", () => {
    const local = "http://localhost:3000";
    const stub = "http://127.0.0.1:3900";
    expect(originFor(stub, local)).toBe(stub);
    expect(originFor("https://stub.test", local)).toBe(GARMIN);
    expect(originFor(undefined, local)).toBe(GARMIN);
    expect(originFor(stub, "https://app.dialed.run")).toBe(GARMIN);
  });

  it("trims what a secret put may carry", () => {
    expect(garminConfigFor(varsOf(" key\n", " owner "), "owner")).toEqual({
      apiKey: "key",
      ownerUserId: "owner",
      origin: GARMIN,
    });
  });

  it.each([
    [undefined, "owner"],
    ["key", undefined],
    ["", "owner"],
    ["key", "  "],
    [undefined, undefined],
  ])("is nobody's with key %j and owner %j", (key, owner) => {
    const vars = varsOf(key, owner);
    expect(garminConfigFor(vars, "owner")).toBeUndefined();
    // A blank owner never matches a blank id either.
    expect(garminConfigFor(vars, "")).toBeUndefined();
  });
});
