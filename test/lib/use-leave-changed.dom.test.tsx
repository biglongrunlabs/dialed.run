import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useLoaderData,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { useLeaveChanged } from "../../src/lib/browser/use-leave-changed";

/**
What the page drawing this read.
*/
function useRead(): string {
  return z.string().parse(useLoaderData({ strict: false }));
}

/**
 * A list and a piece's page, both reading `stored` and writing down what
 * they draw. The piece's page renames it, then leaves for the list.
 */
async function openPieceFromList() {
  let stored = "old";
  const drawn: string[] = [];
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: "/closet",
    loader: () => Promise.resolve(stored),
    component: function List() {
      drawn.push(`list ${useRead()}`);
      return <p>The list</p>;
    },
  });
  const piece = createRoute({
    getParentRoute: () => root,
    path: "/closet/new",
    loader: () => Promise.resolve(stored),
    component: function Piece() {
      const leaveChanged = useLeaveChanged();
      drawn.push(`piece ${useRead()}`);
      return (
        <button
          type="button"
          onClick={() => {
            stored = "new";
            void leaveChanged({ to: "/closet" });
          }}
        >
          Rename
        </button>
      );
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([list, piece]),
    history: createMemoryHistory({ initialEntries: ["/closet"] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
  await act(() => router.navigate({ to: "/closet/new" }));
  drawn.length = 0;
  return { router, drawn };
}

describe("useLeaveChanged (#2546)", () => {
  it("draws the next page only from a fresh read", async () => {
    const { drawn } = await openPieceFromList();

    await userEvent.setup().click(screen.getByRole("button"));

    expect(await screen.findByText("The list")).toBeVisible();
    expect(drawn).toContain("list new");
    expect(drawn).not.toContain("list old");
  });

  it("draws the page it left afresh too, on Back", async () => {
    const { router, drawn } = await openPieceFromList();
    await userEvent.setup().click(screen.getByRole("button"));
    await screen.findByText("The list");
    drawn.length = 0;

    await act(() => router.navigate({ to: "/closet/new" }));

    expect(await screen.findByRole("button")).toBeVisible();
    expect(drawn).toContain("piece new");
    expect(drawn).not.toContain("piece old");
  });
});
