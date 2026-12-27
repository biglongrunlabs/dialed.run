import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A timer a dom test leaves behind fails that test, by name, and only that
 * test (`test/dom-setup.ts`, #1884).
 *
 * `it.fails` counts the setup's `afterEach` as part of its test, so it is
 * what sees the failure. Each one waits out the setup's real five seconds.
 */
describe("a timer a dom test leaves behind", () => {
  const messages: string[] = [];
  const aboutToFire = vi.fn<() => void>();
  let shared: ReturnType<typeof setTimeout>;

  // The file's own, like a module-scope client's: no test here leaked it.
  beforeAll(() => {
    shared = setTimeout(vi.fn<() => void>(), 300_000);
  });

  afterAll(() => {
    clearTimeout(shared);
  });

  it.fails("fails the test that left it", ({ onTestFailed }) => {
    onTestFailed(({ task }) => {
      const errors = task.result?.errors ?? [];
      messages.push(...errors.map((error) => error.message));
    });
    setTimeout(vi.fn<() => void>(), 60_000);
    expect(messages).toEqual([]);
  });

  it("names the timer, and is not failed for one that is not its own", () => {
    expect(messages).toEqual([
      "1 timer(s) still pending 5000ms after the test ended (delays: 60000ms). They would fire into a torn-down window.",
    ]);
  });

  it.fails(
    "fails it with a fake clock still installed",
    ({ onTestFinished }) => {
      // After the setup's hook, which so runs with the fake clock in place.
      onTestFinished(() => {
        vi.useRealTimers();
      });
      setTimeout(vi.fn<() => void>(), 60_000);
      vi.useFakeTimers();
      expect(vi.isFakeTimers()).toBe(true);
    },
  );

  it("passes a test whose timer is about to fire", () => {
    setTimeout(aboutToFire, 50);
    expect(aboutToFire).not.toHaveBeenCalled();
  });

  it("has waited for it before the next test starts", () => {
    expect(aboutToFire).toHaveBeenCalledOnce();
  });
});
