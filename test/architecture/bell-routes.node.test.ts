import ts from "typescript";
import { describe, expect, it } from "vitest";

import { attributeOf, type Element, tagOf } from "./jsx-tree";
import {
  elementsIn,
  heldBy,
  namedAs,
  optionOf,
  type Route,
  routesIn,
} from "./routes";
import { appTree, lastNameOf, SourceTree, wordsIn } from "./source-tree";

/**
 * Every route that draws the bell hands it both counts (FEED-3): the bell
 * draws a number for runs awaiting a verdict, and a route that loaded only
 * the unread count drew a dot where the number belonged — 14 routes did.
 *
 * `BelledLayout`'s props are required now, so the compiler refuses a route
 * that passes only a count. This holds the other half, which types cannot
 * see: that what a route spreads is its loader's, that the loader asked
 * `bellStateFn` (directly, or through the settings and legal loaders that
 * call it on the route's behalf), and that nothing hands the bell a
 * hand-built count.
 */

/**
 * The loaders that fetch the bell for a route, each reaching
 * `bellStateFn` or `bellState` itself. The closet's `garmentLoader` takes
 * `bellStateFn` as an argument.
 */
const BELL_SOURCES = new Set([
  "bellStateFn",
  "howItWorksPageLoader",
  "legalPageLoader",
  "openSourcePageLoader",
]);

const COUNTS = ["unreadCount", "verdictsWaiting", "unreadNotificationCountFn"];

/**
Whether an element draws the bell: `BelledLayout`, or a page handed one.
*/
function isBelled(file: ts.SourceFile, element: Element): boolean {
  return (
    namedAs(file, tagOf(element)) === "BelledLayout" ||
    attributeOf(element, "bell") !== undefined
  );
}

function belledIn({ file }: Route): Element[] {
  return elementsIn(file).filter((element) => isBelled(file, element));
}

/**
Whether a loader's code calls a bell source, or hands one to what it calls.
*/
function doesLoadBell(tree: SourceTree, route: Route): boolean {
  const loader = optionOf(tree, route, "loader");
  if (loader === undefined) return false;
  const { file, node } = loader;
  const isAsking = (child: ts.Node): boolean =>
    (ts.isCallExpression(child) &&
      [child.expression, ...child.arguments].some(
        (part) =>
          ts.isIdentifier(part) && BELL_SOURCES.has(namedAs(file, part.text)),
      )) ||
    ts.forEachChild(child, isAsking) === true;
  return isAsking(node);
}

/**
 * Whether an element spreads what the loader answered: `{...bell}`, or, for
 * a page handed the bell, the whole of it.
 */
function doesSpreadLoaded(element: Element): boolean {
  const opening = ts.isJsxElement(element) ? element.openingElement : element;
  const spreads = opening.attributes.properties.filter((one) =>
    ts.isJsxSpreadAttribute(one),
  );
  const [spread] = spreads;
  if (spread === undefined || spreads.length > 1) return false;
  const isLayout = attributeOf(element, "bell") === undefined;
  const held = heldBy(spread.expression);
  return (
    (!isLayout || lastNameOf(spread.expression) === "bell") &&
    ts.isCallExpression(held) &&
    held.expression.getText() === "Route.useLoaderData"
  );
}

function faultsIn(tree: SourceTree): string[] {
  return routesIn(tree).flatMap((route) => {
    const { file } = route;
    const belled = belledIn(route);
    const words = new Set(wordsIn(file));
    return [
      ...COUNTS.filter((count) => words.has(count)).map(
        (count) => `names ${count}`,
      ),
      ...(belled.length > 0 && !doesLoadBell(tree, route)
        ? ["loads no bell"]
        : []),
      ...(belled.every((element) => doesSpreadLoaded(element))
        ? []
        : ["draws a bell its loader didn't answer"]),
    ].map((fault) => `${file.fileName} ${fault}`);
  });
}

const TREE = appTree();

function faultsOf(options: string, page: string): string[] {
  return faultsIn(
    new SourceTree({
      "src/routes/a.tsx": `import { createFileRoute } from "@tanstack/react-router";
        import { BelledLayout } from "../modules/notifications/components/BelledLayout";
        import { BelledLayout as Shell } from "../modules/notifications/components/BelledLayout";
        import { bellStateFn, bellStateFn as loadBell } from "../modules/notifications/functions";
        export const Route = createFileRoute("/a")({ component: Here, ${options} });
        function Here() { ${page} }`,
    }),
  ).map((fault) => fault.replace("src/routes/a.tsx ", ""));
}

const LOADS = "loader: async () => ({ bell: await bellStateFn() })";
const SPREADS =
  "const { bell } = Route.useLoaderData(); return <BelledLayout {...bell} />;";
const UNLOADED = "loads no bell";
const HAND_BUILT = "draws a bell its loader didn't answer";

describe("every bell-bearing route passes the bell's counts", () => {
  it("finds the routes that draw the bell", () => {
    const belled = routesIn(TREE)
      .filter((route) => belledIn(route).length > 0)
      .map(({ file }) => file.fileName);
    expect(belled.length).toBeGreaterThanOrEqual(30);
    // A2 and A3, the last two feed routes to draw it (R-102).
    expect(belled).toContain("src/routes/feed/attach.$runId.tsx");
    expect(belled).toContain("src/routes/feed/verdict.$entryId.tsx");
    expect(belled).toContain("src/routes/terms.tsx");
  });

  it("loads the bell's state and spreads it whole, on each", () => {
    expect(faultsIn(TREE)).toEqual([]);
  });

  it.each([
    ["the loader's own", LOADS, SPREADS],
    [
      "one handed to a loader that asks it",
      "loader: garmentLoader(getItemFn, bellStateFn)",
      SPREADS,
    ],
    [
      "one read through a name",
      LOADS,
      "const loaded = Route.useLoaderData(); const { bell } = loaded; return <Shell {...bell} />;",
    ],
    [
      "a page handed the bell and the loader's answer",
      LOADS,
      "return <LegalPage {...Route.useLoaderData()} bell={NotificationBell} />;",
    ],
  ])("passes %s", (_name, options, page) => {
    expect(faultsOf(options, page)).toEqual([]);
  });

  it.each([
    ["no loader", "", SPREADS, [UNLOADED]],
    ["a loader without it", "loader: () => page()", SPREADS, [UNLOADED]],
    [
      "one asked for outside the loader",
      "loader: () => page(), head: () => bellStateFn()",
      SPREADS,
      [UNLOADED],
    ],
    [
      "one the loader names and never asks",
      "loader: () => { void bellStateFn; }",
      SPREADS,
      [UNLOADED],
    ],
    [
      "a bell under another name, with none loaded",
      "",
      "const { bell } = Route.useLoaderData(); return <Shell {...bell} />;",
      [UNLOADED],
    ],
    [
      "a bell from somewhere else",
      LOADS,
      "const bell = useBell(); return <BelledLayout {...bell} />;",
      [HAND_BUILT],
    ],
    [
      "a bell it is given",
      LOADS,
      "return loaded.map((bell) => <BelledLayout {...bell} />);",
      [HAND_BUILT],
    ],
    [
      "a bell given by hand in one of two places",
      LOADS,
      "if (x) { const bell = {}; return <BelledLayout {...bell} />; } const { bell } = Route.useLoaderData(); return <BelledLayout {...bell} />;",
      [HAND_BUILT],
    ],
    [
      "the whole answer",
      LOADS,
      "return <BelledLayout {...Route.useLoaderData()} />;",
      [HAND_BUILT],
    ],
    [
      "a count beside the spread",
      LOADS,
      "const { bell } = Route.useLoaderData(); return <BelledLayout {...bell} unreadCount={0} />;",
      ["names unreadCount"],
    ],
    [
      "a count in an object",
      LOADS,
      "return <BelledLayout {...{ verdictsWaiting: 0 }} />;",
      ["names verdictsWaiting", HAND_BUILT],
    ],
    [
      "the count-only loader",
      "loader: () => unreadNotificationCountFn()",
      "return <main />;",
      ["names unreadNotificationCountFn"],
    ],
  ])("refuses %s", (_name, options, page, faults) => {
    expect(faultsOf(options, page)).toEqual(faults);
  });
});
