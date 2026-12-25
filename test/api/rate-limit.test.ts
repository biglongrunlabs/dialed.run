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

/**
 * How many of `asked` requests were allowed and refused. A minute may turn
 * while they run and let as many through again, so a caller asks twice the
 * ceiling and one more: some are refused in any two minutes.
 */
async function tally(asked: number, isAllowed: () => Promise<boolean>) {
  const answers = await Promise.all(Array.from({ length: asked }, isAllowed));
  const allowed = answers.filter(Boolean).length;
  return { allowed, refused: asked - allowed };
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

  it("reads the Worker's own binding by default: 60 in a minute, and then a refusal", async () => {
    const { allowed, refused } = await tally(121, () =>
      isWithinReadLimit("a-busy-token"),
    );
    expect(allowed).toBeGreaterThanOrEqual(60);
    expect(refused).toBeGreaterThanOrEqual(1);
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

  it("reads the Worker's own binding by default: 600 in a minute, and then a refusal", async () => {
    const { allowed, refused } = await tally(1201, () =>
      isWithinSessionLimit("a-busy-session"),
    );
    expect(allowed).toBeGreaterThanOrEqual(600);
    expect(refused).toBeGreaterThanOrEqual(1);
    await expect(isWithinSessionLimit("another-session")).resolves.toBe(true);
  });
});
