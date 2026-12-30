import { describe, expect, it } from "vitest";

import { Drawing, type Tag } from "./drawing";
import { screensDrawnIn } from "./routes";
import { readCode } from "./server-functions";
import { appTree, SourceTree } from "./source-tree";

/**
 * Every screen must stamp `html[data-hydrated="true"]`, and this is the
 * only thing that can say so.
 *
 * `useHydrated` writes that attribute, and the shells call it: `Layout`,
 * `SignedOutFrame` and `Page`. Every e2e spec waits on it before driving a
 * controlled input, because hydration resets component state and a fill
 * that lands first is silently discarded.
 *
 * **The rule was implicit and that is how it broke.** Onboarding is a flow
 * rather than a tab, so O1, O3 and P3 wear `Page` with no `Layout` — and
 * when the signal lived inside `Layout` alone, the three screens that are
 * *entirely* controlled forms were the three without it. Nothing failed at
 * build time, nothing failed in a unit test; the onboarding demo timed out
 * waiting for an attribute that was never coming, which is a long way from
 * the cause (R-53).
 *
 * A shell is any component that calls `useHydrated`, so there is no list
 * of them to keep. A screen wears one in every state it can draw.
 */
function shellAt({ component }: Tag): string[] | undefined {
  return component !== undefined &&
    readCode(component.file, component.fn).calls.some(
      ({ name }) => name === "useHydrated",
    )
    ? [component.name]
    : undefined;
}

function bareScreensIn(tree: SourceTree): string[] {
  const shells = new Drawing(tree, { read: shellAt, way: "least" });
  return screensDrawnIn(tree)
    .filter((screen) => shells.by(screen).length === 0)
    .map(({ file }) => file.fileName);
}

const TREE = appTree();

function isBare(component: string, rest: string): boolean {
  return (
    bareScreensIn(
      new SourceTree({
        "src/routes/a.tsx": `import { createFileRoute } from "@tanstack/react-router";
          import { Shell as Frame, PageHeader } from "../ui";
          export const Route = createFileRoute("/a")({ component: ${component} });
          ${rest}`,
        "src/ui/index.ts": 'export * from "./Shell";',
        "src/ui/Shell.tsx": `import { useHydrated } from "./use-hydrated";
          export function Shell() { useHydrated(); return <main />; }
          export function PageHeader() { return <header />; }`,
        "src/ui/use-hydrated.ts": "export function useHydrated() {}",
      }),
    ).length > 0
  );
}

describe("every screen stamps the hydration signal", () => {
  it("finds the screens", () => {
    expect(screensDrawnIn(TREE).length).toBeGreaterThan(55);
  });

  it("wears a shell that stamps it, in every state", () => {
    expect(bareScreensIn(TREE)).toEqual([]);
  });

  it.each([
    ["a shell", "() => <Frame />"],
    ["one its own component wears", "Here", "const Here = () => <Frame />;"],
    [
      "a shell, or a blank page",
      "Here",
      "function Here() { if (x) return undefined; return <Frame />; }",
    ],
  ])("passes %s", (_name, component, rest = "") => {
    expect(isBare(component, rest)).toBe(false);
  });

  it.each([
    ["none", '() => <div className="mx-auto flex" />'],
    ["a component of a like name", "() => <PageHeader />"],
    ["one in some states", "() => (x ? <Frame /> : <div />)"],
    [
      "one its component never draws",
      "Here",
      "const Other = () => <Frame />; const Here = () => <div />;",
    ],
    ["one in a comment", "() => <div>{/* <Frame /> */}</div>"],
    ["one only when nothing else is given", "() => given ?? <Frame />"],
    [
      "one held in a variable a state never draws",
      "Here",
      "function Here() { const main = <Frame />; if (x) return <div />; return main; }",
    ],
  ])("refuses %s", (_name, component, rest = "") => {
    expect(isBare(component, rest)).toBe(true);
  });
});
