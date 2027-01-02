import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { ProfileAtHandle } from "../../src/modules/feed/following/profiles";
import {
  orBackToFeed,
  orHandlePage,
  redirectTo,
  toHandlePage,
  toHandleWhenId,
} from "../../src/modules/feed/redirect";
import { account } from "../auth/app-sessions";

/**
 * What every feed route sends a viewer away through. A wrapper that didn't
 * throw would let each of them carry on.
 */
describe("redirectTo", () => {
  it("throws the redirect rather than returning it", () => {
    // `redirect()` *returns* a Response. A wrapper that forgot to throw
    // would let every guarded loader carry on regardless.
    expect(() => redirectTo({ to: "/auth/login" })).toThrow();
  });

  it("throws something a router recognises as a redirect", () => {
    try {
      redirectTo({ to: "/auth/login" });
    } catch (error) {
      expect(isRedirect(error)).toBe(true);
      expect(error).toMatchObject({ options: { to: "/auth/login" } });
      return;
    }
    throw new Error("expected a redirect");
  });
});

/**
 * A `null` handle, which is what a runner who has none yet is read back
 * with. Parsed rather than written, because `unicorn/no-null` forbids the
 * literal.
 */
const NO_HANDLE = z.null().parse(JSON.parse("null"));

function redirectFrom(work: () => unknown): { to: unknown } {
  try {
    work();
  } catch (error) {
    if (isRedirect(error))
      return (error as { options: { to: unknown } }).options;
    throw error;
  }
  throw new Error("expected a redirect");
}

describe("orBackToFeed", () => {
  it("hands the value back when it is there", () => {
    const entry = { id: "01ENTRY" };
    expect(orBackToFeed(entry)).toBe(entry);
  });

  it("sends a viewer back to the feed when it is not", () => {
    // The same answer for "does not exist" and "you may not see it":
    // telling someone a private entry exists is most of what they wanted
    // to know.
    expect(
      redirectFrom(() => {
        orBackToFeed(undefined);
      }).to,
    ).toBe("/feed");
  });
});

describe("orHandlePage", () => {
  it("hands back a runner or a changed handle, as they are", () => {
    const changed: ProfileAtHandle = { kind: "changed" };
    const runner: ProfileAtHandle = {
      kind: "runner",
      followedAt: undefined,
      profile: {
        userId: "01RAVI",
        username: "ravi_k",
        cityLabel: "Portland",
        recentPublicEntries: [],
        units: { temp: "f", distance: "mi" },
      },
    };
    expect(orHandlePage(changed)).toBe(changed);
    expect(orHandlePage(runner)).toBe(runner);
  });

  it("sends the viewer's own handle to G, not to a Follow on themself", () => {
    expect(
      redirectFrom(() => {
        orHandlePage({ kind: "own" });
      }).to,
    ).toBe("/feed/me");
  });

  it("renders a handle with nobody behind it, never a redirect (round 28 #11)", () => {
    // `profileAtHandle` answers a never-held handle and a hidden runner
    // with the deleted account's `gone`; the page gets it as it is.
    const gone: ProfileAtHandle = { kind: "gone" };
    expect(orHandlePage(gone)).toBe(gone);
  });
});

describe("toHandlePage", () => {
  it("sends H by id to the runner's /feed/u/<handle>", () => {
    expect(
      redirectFrom(() => toHandlePage({ username: "ravi_k" })),
    ).toMatchObject({ to: "/feed/u/$handle", params: { handle: "ravi_k" } });
  });

  it("sends a runner the viewer may not see, or one with no handle, back to the feed", () => {
    expect(redirectFrom(() => toHandlePage(undefined)).to).toBe("/feed");
    expect(redirectFrom(() => toHandlePage({ username: NO_HANDLE })).to).toBe(
      "/feed",
    );
  });
});

describe("toHandleWhenId", () => {
  const ID = "01JABCDEFGHJKMNPQRSTVWXYZ0";

  it("asks an id for its runner's handle and sends the viewer there", async () => {
    const handleOf = vi.fn(() => Promise.resolve({ username: "ravi_k" }));

    const landed = toHandleWhenId(ID, handleOf);

    expect(handleOf).toHaveBeenCalledWith(ID);
    await expect(landed).rejects.toSatisfy(isRedirect);
    await expect(landed).rejects.toMatchObject({
      options: { to: "/feed/u/$handle", params: { handle: "ravi_k" } },
    });
  });

  it("knows the id sign-up gives a runner, which is no ULID (#2144)", async () => {
    const { userId } = await account();
    const handleOf = vi.fn(() => Promise.resolve({ username: "ravi_k" }));

    await expect(toHandleWhenId(userId, handleOf)).rejects.toMatchObject({
      options: { to: "/feed/u/$handle", params: { handle: "ravi_k" } },
    });
    expect(handleOf).toHaveBeenCalledWith(userId);
  });

  it.each(["a".repeat(31), "a".repeat(33), `${"a".repeat(31)}_`])(
    "leaves %s for the page: neither shape of id",
    async (segment) => {
      const handleOf = vi.fn(() => Promise.resolve({ username: "ravi_k" }));

      await expect(toHandleWhenId(segment, handleOf)).resolves.toBeUndefined();
      expect(handleOf).not.toHaveBeenCalled();
    },
  );

  it("sends an id the viewer may not see back to the feed", async () => {
    const landed = toHandleWhenId(ID, () => Promise.resolve(void 0));

    await expect(landed).rejects.toMatchObject({ options: { to: "/feed" } });
  });

  it("leaves a handle for the page, without asking", async () => {
    const handleOf = vi.fn(() => Promise.resolve({ username: "ravi_k" }));

    await expect(toHandleWhenId("ravi_k", handleOf)).resolves.toBeUndefined();
    // Lowercase, so never an id, even at an id's length.
    await expect(
      toHandleWhenId(ID.toLowerCase(), handleOf),
    ).resolves.toBeUndefined();
    expect(handleOf).not.toHaveBeenCalled();
  });
});
