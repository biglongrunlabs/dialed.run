import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_CHANGED_KEY,
  onAccountNews,
  openAfresh,
} from "../../src/lib/browser/open-afresh";
import { SESSION_OWNER_KEY } from "../../src/lib/browser/session-memo";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function watchLoads() {
  return vi.spyOn(globalThis.location, "replace").mockImplementation(() => {
    // The page load itself is not under test.
  });
}

describe("openAfresh", () => {
  it("speaks under one of the app's own storage names", () => {
    watchLoads();
    void openAfresh("/feed");
    expect(Object.keys(localStorage)).toEqual([
      expect.stringMatching(/^dialed\.run:./),
    ]);
  });

  it("tells the other tabs something new each time, then loads the page in this one's place", () => {
    const load = watchLoads();
    const told: unknown[] = [];
    load.mockImplementation(() => {
      told.push(localStorage.getItem(ACCOUNT_CHANGED_KEY));
    });
    void openAfresh("/feed");
    void openAfresh("/");
    expect(load.mock.calls).toEqual([["/feed"], ["/"]]);
    expect(told).toEqual([expect.any(String), expect.any(String)]);
    expect(told[0]).not.toBe(told[1]);
  });

  it("loads the page when storage is refused", () => {
    const load = watchLoads();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    void openAfresh("/feed");
    expect(load.mock.calls).toEqual([["/feed"]]);
  });
});

function show(isPutBack: boolean): void {
  const event = new Event("pageshow");
  Object.assign(event, { persisted: isPutBack });
  globalThis.dispatchEvent(event);
}

describe("onAccountNews", () => {
  it.each([
    ["an account change", { key: ACCOUNT_CHANGED_KEY }],
    ["a new owner", { key: SESSION_OWNER_KEY }],
    ["a cleared storage", {}],
  ])("hears %s from another tab, until unsubscribed", (_what, init) => {
    const hear = vi.fn();
    const stop = onAccountNews(hear);
    globalThis.dispatchEvent(new StorageEvent("storage", init));
    expect(hear).toHaveBeenCalledTimes(1);
    stop();
    globalThis.dispatchEvent(new StorageEvent("storage", init));
    expect(hear).toHaveBeenCalledTimes(1);
  });

  it("hears nothing in any other key", () => {
    const hear = vi.fn();
    const stop = onAccountNews(hear);
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "dialed.run:theme" }),
    );
    expect(hear).not.toHaveBeenCalled();
    stop();
  });

  it("hears a page the browser put back, not one it loaded, until unsubscribed", () => {
    const hear = vi.fn();
    const stop = onAccountNews(hear);
    show(false);
    expect(hear).not.toHaveBeenCalled();
    show(true);
    expect(hear).toHaveBeenCalledTimes(1);
    stop();
    show(true);
    expect(hear).toHaveBeenCalledTimes(1);
  });
});
