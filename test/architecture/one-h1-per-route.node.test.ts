import { describe, expect, it } from "vitest";

import { Drawing } from "./drawing";
import { EXCLUSIVE, headingsAt } from "./headings";
import { screensDrawnIn } from "./routes";
import { appTree, SourceTree } from "./source-tree";

/**
 * Rule 04 · **one `<h1>` per screen**, on every route.
 *
 * *"A screen with no heading is a bug"* — and two of them are: a screen
 * with none announces nothing when a reader jumps by heading, and a screen
 * with two makes "the heading" ambiguous for the whole page.
 *
 * Two spellings are in use and both are correct — `<Page title>`, which
 * renders the `h1` itself, and a hand-written `<h1>` in a component the
 * route renders.
 *
 * It asks each screen twice, for the most and the least it can draw, so a
 * screen that has its heading in one state and none in another is caught.
 * `one-h1-per-component.node.test.ts` asks the first half of every
 * component, whether a route draws it yet or not.
 */
function wrongIn(tree: SourceTree): string[] {
  const most = new Drawing(tree, { read: headingsAt, way: "most" });
  const least = new Drawing(tree, { read: headingsAt, way: "least" });
  return screensDrawnIn(tree)
    .filter(({ file, name }) => !EXCLUSIVE.has(`${file.fileName}#${name}`))
    .flatMap((screen) => {
      const each = [least.by(screen).length, most.by(screen).length];
      return each.every((count) => count === 1)
        ? []
        : `${screen.file.fileName}: ${each.join(" to ")} headings`;
    });
}

const TREE = appTree();

function wrongFor(component: string, rest = ""): string[] {
  return wrongIn(
    new SourceTree({
      "src/routes/a.tsx": `import { createFileRoute } from "@tanstack/react-router";
        import { Head as Heading } from "../modules/x";
        import { Page } from "../ui";
        export const Route = createFileRoute("/a")({ component: ${component} });
        ${rest}`,
      "src/modules/x/index.ts": 'export { Head } from "./components/Head";',
      "src/modules/x/components/Head.tsx":
        "export function Head() { return <h1>x</h1>; }",
      "src/ui/index.ts": 'export { Page } from "./Page";',
      "src/ui/Page.tsx":
        "export function Page({ title }) { return <main>{title && <h1>{title}</h1>}</main>; }",
    }),
  );
}

describe("04 · one h1 per screen", () => {
  it("finds the screens, so nothing below is vacuous", () => {
    const screens = screensDrawnIn(TREE).map(({ file }) => file.fileName);
    expect(screens.length).toBeGreaterThan(55);
    // `/desk` renders an `<Outlet>` around its pages and no heading; each
    // page under it is still a screen with its own.
    expect(screens).not.toContain("src/routes/desk/route.tsx");
    expect(screens).toContain("src/routes/desk/index.tsx");
    expect(screens).toContain("src/routes/desk/codes.tsx");
  });

  it("draws exactly one heading on each, in every state", () => {
    expect(wrongIn(TREE)).toEqual([]);
  });

  it.each([
    ["an h1 of its own", "() => <h1>a</h1>"],
    ["a titled Page", '() => <Page title="a" />'],
    ["another component's, through a barrel", "() => <Heading />"],
    ["a Page with no title round one", "() => <Page><Heading /></Page>"],
    ["one or the other", '() => (x ? <Heading /> : <Page title="b" />)'],
    [
      "one, or another without it",
      "() => given ?? <Heading />",
      "const given = <h1>a</h1>;",
    ],
    [
      "one held in a variable",
      "Here",
      "function Here() { const main = <Heading />; if (x) return <h1>a</h1>; return main; }",
    ],
    [
      "one held twice over",
      "Here",
      "function Here() { const top = <Heading />; const all = { top }; return <main>{all.top}</main>; }",
    ],
    [
      "a component of its own",
      "Here",
      "function Here() { const Top = () => <Heading />; return <main><Top /></main>; }",
    ],
  ])("passes %s", (_name, component, rest = "") => {
    expect(wrongFor(component, rest)).toEqual([]);
  });

  it.each([
    ["none", "() => <main />", "0 to 0"],
    ["a Page with no title", '() => <Page width="narrow" />', "0 to 0"],
    ["two", "() => <main><h1>a</h1><h1>b</h1></main>", "2 to 2"],
    ["its own and another's", "() => <><h1>a</h1><Heading /></>", "2 to 2"],
    ["the same component twice", "() => <><Heading /><Heading /></>", "2 to 2"],
    ["one in some states", "() => <>{x && <Heading />}</>", "0 to 1"],
    [
      "a heading in a comment",
      "() => <main>{/* <h1>a</h1> */}</main>",
      "0 to 0",
    ],
    [
      "one held in a variable a state never draws",
      "Here",
      "0 to 1",
      "function Here() { const main = <Heading />; if (x) return <div />; return main; }",
    ],
    [
      "one held in a variable and drawn twice",
      "Here",
      "2 to 2",
      "function Here() { const top = <Heading />; return <>{top}{top}</>; }",
    ],
    [
      "one a function of its own draws twice",
      "Here",
      "0 to 2",
      "function Here() { function top() { return <h1>a</h1>; } return <>{top()}{top()}</>; }",
    ],
    [
      "one only when nothing else is given",
      "() => given ?? <h1>a</h1>",
      "0 to 1",
    ],
    [
      "one only when nothing else is there",
      "() => given || <h1>a</h1>",
      "0 to 1",
    ],
  ])("refuses %s", (_name, component, count, rest = "") => {
    expect(wrongFor(component, rest)).toEqual([
      `src/routes/a.tsx: ${count} headings`,
    ]);
  });

  it.each([
    "let main = <h1>a</h1>; return main;",
    "let main; main = <h1>a</h1>; return main;",
    "const [main] = [<h1>a</h1>]; return main;",
    "const rows = []; rows.push(<h1>a</h1>); return rows;",
    "switch (x) { case 1: const main = <h1>a</h1>; return main; }",
  ])("says it can't follow a heading through %s", (body) => {
    expect(() => wrongFor("Here", `function Here() { ${body} }`)).toThrow(
      /can't follow/u,
    );
  });

  it("reads the component the route names, not the ones beside it", () => {
    const beside = "function Other() { return <h1>b</h1>; }";
    expect(
      wrongFor("Here", `${beside} function Here() { return <main />; }`),
    ).toEqual(["src/routes/a.tsx: 0 to 0 headings"]);
  });
});
