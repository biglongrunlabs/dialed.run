import { describe, expect, it, vi } from "vitest";

import {
  isWithinReadLimit,
  isWithinSessionLimit,
} from "../../src/modules/api/rate-limit";

/**
 * The API's ceilings, a read token's (design 346 gate step 7) and a
 * session's (design 420): each limiter is asked by the credential's id,
 * and its answer is the answer.
 */
function limiter(isAllowed: boolean) {
  const limit = vi.fn<RateLimit["limit"]>(() =>
    Promise.resolve({ success: isAllowed }),
  );
  return { limit };
}

describe("isWithinReadLimit", () => {
  it("asks the limiter by the token's id, and allows what it allows", async () => {
    const allowing = limiter(true);
    await expect(isWithinReadLimit("t1", allowing)).resolves.toBe(true);
    expect(allowing.limit).toHaveBeenCalledExactlyOnceWith({ key: "t1" });
  });

  it("refuses what it refuses", async () => {
    await expect(isWithinReadLimit("t1", limiter(false))).resolves.toBe(false);
  });

  it("asks nothing where the app is not on https, and allows", async () => {
    const refusing = limiter(false);
    await expect(
      isWithinReadLimit("t1", refusing, "http://localhost:3000"),
    ).resolves.toBe(true);
    expect(refusing.limit).not.toHaveBeenCalled();
  });

  it("reads the Worker's own binding by default: the 61st in a minute is refused", async () => {
    const answers = await Promise.all(
      Array.from({ length: 61 }, () => isWithinReadLimit("a-busy-token")),
    );
    expect(answers.filter(Boolean)).toHaveLength(60);
  });
});

describe("isWithinSessionLimit", () => {
  it("asks the limiter by the session's id, and allows what it allows", async () => {
    const allowing = limiter(true);
    await expect(isWithinSessionLimit("s1", allowing)).resolves.toBe(true);
    expect(allowing.limit).toHaveBeenCalledExactlyOnceWith({ key: "s1" });
  });

  it("refuses what it refuses", async () => {
    await expect(isWithinSessionLimit("s1", limiter(false))).resolves.toBe(
      false,
    );
  });

  it("asks nothing where the app is not on https, and allows", async () => {
    const refusing = limiter(false);
    await expect(
      isWithinSessionLimit("s1", refusing, "http://localhost:3000"),
    ).resolves.toBe(true);
    expect(refusing.limit).not.toHaveBeenCalled();
  });

  it("reads the Worker's own binding by default: the 601st in a minute is refused", async () => {
    const answers = await Promise.all(
      Array.from({ length: 601 }, () => isWithinSessionLimit("a-busy-session")),
    );
    expect(answers.filter(Boolean)).toHaveLength(600);
    await expect(isWithinSessionLimit("another-session")).resolves.toBe(true);
  });
});
