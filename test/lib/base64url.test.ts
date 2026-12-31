import { describe, expect, it } from "vitest";

import { base64Url } from "../../src/lib/base64url";

describe("base64Url", () => {
  it("spells every + as - and every / as _", () => {
    // Plain base64 spells these "++++" and "////".
    expect(base64Url(Uint8Array.of(0xfb, 0xef, 0xbe))).toBe("----");
    expect(base64Url(Uint8Array.of(0xff, 0xff, 0xff))).toBe("____");
  });

  it("leaves off the padding, one sign or two", () => {
    expect(base64Url(Uint8Array.of(1, 2))).toBe("AQI");
    expect(base64Url(Uint8Array.of(1))).toBe("AQ");
  });

  it("changes nothing else, and spells no bytes as nothing", () => {
    expect(base64Url(new TextEncoder().encode("dialed"))).toBe("ZGlhbGVk");
    expect(base64Url(new Uint8Array())).toBe("");
  });
});
