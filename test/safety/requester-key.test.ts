import { describe, expect, it } from "vitest";

import { inboxKey } from "../../src/modules/ops/limits";
import {
  ipKey,
  ipSigningKey,
} from "../../src/modules/safety/takedowns/requester-key";

/**
 * Design 137: two addresses that reach one inbox are one requester.
 */
describe("inboxKey", () => {
  it("reads Gmail's dots, tags and googlemail as one inbox", () => {
    for (const address of [
      "me@gmail.com",
      "M.E@gmail.com",
      "me+1@gmail.com",
      "m.e+takedown@googlemail.com",
    ]) {
      expect(inboxKey(address)).toBe("me@gmail.com");
    }
  });

  it("drops the tag Outlook, iCloud and Yahoo use", () => {
    expect(inboxKey("me+x@outlook.com")).toBe("me@outlook.com");
    expect(inboxKey("me+x@icloud.com")).toBe("me@icloud.com");
    expect(inboxKey("me-x@yahoo.com")).toBe("me@yahoo.com");
  });

  it("drops a +tag on any other domain, and keeps its dots", () => {
    expect(inboxKey("first.last+abc@example.org")).toBe(
      "first.last@example.org",
    );
    // Everything from the first `+` on, however many follow it.
    expect(inboxKey("me+a+b@example.org")).toBe("me@example.org");
  });

  it("lowercases and trims, and leaves a plain address alone", () => {
    expect(inboxKey("  Sam@Example.com ")).toBe("sam@example.com");
    expect(inboxKey("sam@example.com")).toBe("sam@example.com");
  });

  it("keys an address validator will not read by its lowercase", () => {
    // `normalizeEmail` answers false for what is not an address; the form
    // never sends one, and the key still has to be something.
    expect(inboxKey("Not An Address")).toBe("not an address");
  });

  it("keeps an address Gmail's rules would empty, minus its tag", () => {
    // validator answers false for "+x@gmail.com": nothing before the @.
    expect(inboxKey("+x@gmail.com")).toBe("@gmail.com");
    expect(inboxKey("A.B+x@Example.com")).toBe("a.b@example.com");
  });
});

describe("ipKey", () => {
  it("is a keyed hex HMAC: the same IP and secret give the same key", async () => {
    const one = await ipKey("203.0.113.9", "secret");
    expect(one).toMatch(/^[0-9a-f]{64}$/u);
    expect(await ipKey("203.0.113.9", "secret")).toBe(one);
    // RFC 4231 test case 2: HMAC-SHA-256, not a bare hash.
    expect(await ipKey("what do ya want for nothing?", "Jefe")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("differs by IP and by secret", async () => {
    const base = await ipKey("203.0.113.9", "secret");
    expect(await ipKey("203.0.113.10", "secret")).not.toBe(base);
    expect(await ipKey("203.0.113.9", "other")).not.toBe(base);
  });

  it("keys every address in one IPv6 /64 the same, and two /64s apart (SA-M11)", async () => {
    const one = await ipKey("2001:db8:1:2::1", "secret");
    expect(await ipKey("2001:db8:1:2:ffff::9", "secret")).toBe(one);
    expect(await ipKey("2001:db8:1:2::/64", "secret")).toBe(one);
    expect(await ipKey("2001:db8:1:3::1", "secret")).not.toBe(one);
  });

  it("signs with a key that cannot be read back out", async () => {
    const key = await ipSigningKey("secret");
    expect(key.extractable).toBe(false);
    expect(key.usages).toStrictEqual(["sign"]);
  });

  it("is absent without the address or the secret", async () => {
    expect(await ipKey(undefined, "secret")).toBeUndefined();
    expect(await ipKey("203.0.113.9", undefined)).toBeUndefined();
    expect(await ipKey("203.0.113.9", "")).toBeUndefined();
  });
});
