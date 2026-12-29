import { describe, expect, it } from "vitest";

import {
  marketingHost,
  marketingInviteUrl,
  marketingOrigin,
} from "../../src/lib/marketing";

describe("the marketing site's addresses (D-99, design 187)", () => {
  it("is dialed.run, over https", () => {
    expect(marketingOrigin()).toBe("https://dialed.run");
  });

  it("names the origin's own host, so the two cannot drift", () => {
    expect(marketingHost()).toBe(new URL(marketingOrigin()).hostname);
  });

  it("asks for an invite at /invite", () => {
    expect(marketingInviteUrl()).toBe("https://dialed.run/invite");
  });
});
