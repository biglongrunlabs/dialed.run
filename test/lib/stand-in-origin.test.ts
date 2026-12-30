import { describe, expect, it } from "vitest";

import { standInOrigin } from "../../src/lib/stand-in-origin";

/**
 * Where an outside service is asked (#2438): at its own address, unless
 * the setting and the app are both plain http on this machine.
 */
const REAL = "https://service.example";
const STUB = "http://127.0.0.1:3900";
const APP = "http://localhost:3000";

describe("standInOrigin", () => {
  it.each([
    ["127.0.0.1", STUB, STUB],
    ["localhost", "http://localhost:3907", "http://localhost:3907"],
    ["one with a path", "http://localhost:3900/x/", "http://localhost:3900"],
  ])("takes a stand-in on %s, by its origin", (_case, setting, asked) => {
    expect(standInOrigin(setting, APP, REAL)).toBe(asked);
  });

  it.each([
    ["unset", undefined],
    ["blank", ""],
    ["https", "https://localhost:3900"],
    ["another host", "http://stub.example:3900"],
    ["a host that only starts like one", "http://localhost.example"],
    ["a user named localhost at another host", "http://localhost@evil.example"],
    ["a list that reads as one", [STUB]],
  ])("asks the service when the setting is %s", (_case, setting) => {
    expect(standInOrigin(setting, APP, REAL)).toBe(REAL);
  });

  it.each([
    ["unset", undefined],
    ["a deployment's", "https://app.example"],
    ["a list that reads as a local one", [APP]],
  ])("asks the service when the app's own address is %s", (_case, own) => {
    expect(standInOrigin(STUB, own, REAL)).toBe(REAL);
  });
});
