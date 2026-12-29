import {
  RouterContextProvider,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CARRIED_EMAIL_KEY,
  writeCarriedEmail,
} from "../../src/lib/browser/carried-email";
import { ACCOUNT_CHANGED_KEY } from "../../src/lib/browser/open-afresh";
import { AccountWatch } from "../../src/modules/auth/components/AccountWatch";
import type { Who } from "../../src/lib/browser/page-account";

const RUNNER = "dana.k@hey.com";

const nobody = (): Promise<Who> => Promise.resolve({});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  document.documentElement.hidden = false;
  vi.restoreAllMocks();
});

/**
 * A page loaded for `email`, or for nobody, watching, with `ask` as the
 * server's answer to who is signed in now.
 */
async function openPage(email: string | undefined, ask: () => Promise<Who>) {
  const reload = vi
    .spyOn(globalThis.location, "reload")
    .mockImplementation(() => {
      // The reload itself is not under test.
    });
  const rootRoute = createRootRoute({
    loader: () => ({ signedIn: email !== undefined, email, theme: "system" }),
    component: () => <AccountWatch ask={ask} />,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  return { reload, router, ...render(<RouterProvider router={router} />) };
}

function hearFromAnotherTab(): void {
  globalThis.dispatchEvent(
    new StorageEvent("storage", { key: ACCOUNT_CHANGED_KEY }),
  );
}

function putBack(): void {
  const event = new Event("pageshow");
  Object.assign(event, { persisted: true });
  globalThis.dispatchEvent(event);
}

describe("AccountWatch", () => {
  it("reloads once another tab changed the account", async () => {
    const { reload } = await openPage(RUNNER, nobody);
    expect(reload).not.toHaveBeenCalled();
    hearFromAnotherTab();
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });

  it("stays when it is the same runner after all, or when nobody can say", async () => {
    const ask = vi
      .fn<() => Promise<Who>>()
      .mockResolvedValueOnce({ email: RUNNER })
      .mockRejectedValueOnce(new Error("no answer"));
    const { reload } = await openPage(RUNNER, ask);
    hearFromAnotherTab();
    hearFromAnotherTab();
    await vi.waitFor(() => {
      expect(ask).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it("asks by the way it was last given", async () => {
    const first = vi.fn(nobody);
    const second = vi.fn(nobody);
    const { router, unmount } = await openPage(RUNNER, nobody);
    unmount();
    const watchBy = (ask: () => Promise<Who>) => (
      <RouterContextProvider router={router}>
        <AccountWatch ask={ask} />
      </RouterContextProvider>
    );
    const { rerender } = render(watchBy(first));
    rerender(watchBy(second));
    hearFromAnotherTab();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("stops listening once it is gone", async () => {
    const ask = vi.fn(() => Promise.resolve({}));
    const { unmount } = await openPage(RUNNER, ask);
    unmount();
    hearFromAnotherTab();
    expect(ask).not.toHaveBeenCalled();
  });

  it("reloads a page the browser put back, asking nothing, until it is gone", async () => {
    const ask = vi.fn(() => Promise.resolve({ email: RUNNER }));
    const { reload, unmount } = await openPage(RUNNER, ask);
    putBack();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    unmount();
    putBack();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("drops the address kept for log-in on a page loaded signed in, and keeps it signed out", async () => {
    writeCarriedEmail(RUNNER);
    const { unmount } = await openPage(undefined, nobody);
    expect(sessionStorage.getItem(CARRIED_EMAIL_KEY)).toBe(RUNNER);
    unmount();
    await openPage(RUNNER, nobody);
    expect(sessionStorage.getItem(CARRIED_EMAIL_KEY)).toBeNull();
  });
});
