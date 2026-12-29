import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isPageOf,
  openAfreshUnlessSame,
} from "../../src/lib/browser/page-account";

const RUNNER = "dana.k@hey.com";
const ANOTHER = "ravi@hey.com";

/**
 * The root's match on a page loaded for `email`, or for nobody.
 */
function loadedFor(email?: string): unknown {
  return {
    loaderData: { signedIn: email !== undefined, email, theme: "dark" },
  };
}

describe("isPageOf", () => {
  it("is the page of whoever it was loaded for, nobody included", () => {
    expect(isPageOf(loadedFor(RUNNER), { email: RUNNER })).toBe(true);
    expect(isPageOf(loadedFor(), { email: undefined })).toBe(true);
    expect(isPageOf(loadedFor(RUNNER), { email: ANOTHER })).toBe(false);
    expect(isPageOf(loadedFor(RUNNER), {})).toBe(false);
    expect(isPageOf(loadedFor(), { email: RUNNER })).toBe(false);
  });

  it.each(["system", "light", "dark"])(
    "reads an answer with the %s theme",
    (theme) => {
      expect(isPageOf({ loaderData: { theme } }, {})).toBe(true);
    },
  );

  it("is nobody's when the page never asked, or has no answer yet", () => {
    expect(isPageOf({ loaderData: { signedIn: false } }, {})).toBe(false);
    expect(isPageOf({}, {})).toBe(false);
    expect(isPageOf(undefined, {})).toBe(false);
  });
});

describe("openAfreshUnlessSame", () => {
  let loads: string[] = [];

  beforeEach(() => {
    loads = [];
    vi.stubGlobal("location", {
      replace: (href: string) => {
        loads.push(href);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const arrival = {
    rootMatch: loadedFor(RUNNER),
    href: "/?from=x",
    cause: "enter",
    isInBrowser: true,
  } as const;

  it("loads the page afresh for somebody else, and never settles", async () => {
    const settled = vi.fn();
    void openAfreshUnlessSame({ email: ANOTHER }, arrival).then(settled);
    await vi.waitFor(() => {
      expect(loads).toEqual(["/?from=x"]);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(settled).not.toHaveBeenCalled();
  });

  it("does so on a page that stays, too", async () => {
    void openAfreshUnlessSame({}, { ...arrival, cause: "stay" });
    await vi.waitFor(() => {
      expect(loads).toEqual(["/?from=x"]);
    });
  });

  it.each([
    ["the same runner", { email: RUNNER }, arrival],
    ["a preload", {}, { ...arrival, cause: "preload" }],
    ["the server", {}, { ...arrival, isInBrowser: false }],
  ] as const)("does nothing for %s", async (_what, who, how) => {
    await openAfreshUnlessSame(who, how);
    expect(loads).toEqual([]);
  });
});
