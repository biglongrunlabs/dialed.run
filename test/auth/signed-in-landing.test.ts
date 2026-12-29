import { isRedirect } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  goOnSignedIn,
  onIfSignedIn,
} from "../../src/modules/auth/signed-in-landing";

const RUNNER = "dana.k@hey.com";
const HERE = "/auth/login?carried=run";

/**
 * The root's match on a page loaded for `email`, or for nobody.
 */
function loadedFor(email?: string): unknown {
  return {
    loaderData: { signedIn: email !== undefined, email, theme: "dark" },
  };
}

/**
 * The page loads asked for. One never settles, so a call that asks for one
 * is not awaited here.
 */
const loads: string[] = [];

beforeEach(() => {
  loads.length = 0;
  vi.stubGlobal("location", {
    replace: (href: string) => {
      loads.push(href);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const requiresNone = () => Promise.resolve(false);
const requiresSteps = () => Promise.resolve(true);

/**
 * What `onIfSignedIn` threw for one arrival, or `undefined` when it let
 * the form show.
 */
async function landingFor(
  isSignedIn: boolean,
  redirect: string | undefined,
  {
    cause = "enter",
    requiresOnboarding = requiresNone,
  }: Readonly<{
    cause?: "enter" | "preload" | "stay";
    requiresOnboarding?: () => Promise<boolean>;
  }> = {},
): Promise<unknown> {
  try {
    await onIfSignedIn(
      {
        signedIn: () =>
          Promise.resolve({
            signedIn: isSignedIn,
            email: isSignedIn ? RUNNER : undefined,
          }),
        requiresOnboarding,
      },
      {
        cause,
        search: { redirect },
        location: { href: HERE },
        matches: [loadedFor(isSignedIn ? RUNNER : undefined)],
      },
      true,
    );
  } catch (error: unknown) {
    return error;
  }
  return undefined;
}

/**
 * That `thrown` is a redirect to `href`.
 */
function sentTo(thrown: unknown, href: string): void {
  expect(isRedirect(thrown)).toBe(true);
  expect(thrown).toMatchObject({ options: { href } });
}

describe("onIfSignedIn (#1386)", () => {
  it("shows the form to a visitor who is signed out", async () => {
    expect(await landingFor(false, undefined)).toBeUndefined();
    expect(await landingFor(false, "/call")).toBeUndefined();
  });

  it("sends a runner already signed in to the feed", async () => {
    sentTo(await landingFor(true, undefined), "/feed");
    sentTo(await landingFor(true, undefined, { cause: "preload" }), "/feed");
  });

  it("sends them to onboarding while it is unfinished (#2452)", async () => {
    sentTo(
      await landingFor(true, undefined, { requiresOnboarding: requiresSteps }),
      "/onboarding/calibrate",
    );
  });

  it("sends them to the feed when nobody can say whether it is", async () => {
    sentTo(
      await landingFor(true, undefined, {
        requiresOnboarding: () => Promise.reject(new Error("no answer")),
      }),
      "/feed",
    );
  });

  it("sends them to the way back they carried, search and all, whatever onboarding is", async () => {
    const requiresOnboarding = vi.fn(requiresSteps);
    sentTo(await landingFor(true, "/call", { requiresOnboarding }), "/call");
    sentTo(
      await landingFor(true, "/runs/new?from=x", { requiresOnboarding }),
      "/runs/new?from=x",
    );
    expect(requiresOnboarding).not.toHaveBeenCalled();
  });

  it("parses the way back again: off the site, or back into log-in, is the feed", async () => {
    sentTo(await landingFor(true, "//evil.example/x"), "/feed");
    sentTo(await landingFor(true, "https://evil.example/"), "/feed");
    sentTo(await landingFor(true, "/auth/login"), "/feed");
  });

  it("asks nothing when only the page's own search changed", async () => {
    const signedIn = vi.fn(() => Promise.resolve({ signedIn: true }));
    await expect(
      onIfSignedIn(
        { signedIn, requiresOnboarding: requiresNone },
        {
          cause: "stay",
          search: { redirect: "/call" },
          location: { href: HERE },
          matches: [loadedFor()],
        },
        true,
      ),
    ).resolves.toBeUndefined();
    expect(signedIn).not.toHaveBeenCalled();
  });

  it.each([
    ["a session that ended", RUNNER, { signedIn: false }],
    ["a log-in in another tab", undefined, { signedIn: true, email: RUNNER }],
  ])(
    "loads log-in afresh, its search kept, after %s",
    async (_what, loadedAs, who) => {
      const requiresOnboarding = vi.fn(requiresNone);
      void onIfSignedIn(
        { signedIn: () => Promise.resolve(who), requiresOnboarding },
        {
          cause: "enter",
          search: {},
          location: { href: HERE },
          matches: [loadedFor(loadedAs)],
        },
        true,
      );
      await vi.waitFor(() => {
        expect(loads).toEqual([HERE]);
      });
      expect(requiresOnboarding).not.toHaveBeenCalled();
    },
  );
});

describe("goOnSignedIn (#2452)", () => {
  it.each([
    ["the feed", undefined, requiresNone, "/feed"],
    [
      "onboarding while it is unfinished",
      undefined,
      requiresSteps,
      "/onboarding/calibrate",
    ],
    [
      "the way back it carried first",
      "/runs/new?from=x",
      requiresSteps,
      "/runs/new?from=x",
    ],
  ])(
    "loads %s as a page of its own, in log-in's place",
    async (_where, carried, requiresOnboarding, href) => {
      void goOnSignedIn(carried, requiresOnboarding);
      await vi.waitFor(() => {
        expect(loads).toEqual([href]);
      });
    },
  );
});
